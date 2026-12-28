-- ==============================================================================
-- As dicas escritas nas lições chegam a quem está aprendendo, uma de cada vez.
--
-- Toda lição já tinha dicas no banco, mas a coluna fica oculta (a última é quase a
-- solução) e nenhuma tela as mostrava: sem o assistente de IA, quem travava não tinha ajuda.
--
-- `get_lesson_hints` lista os títulos e só devolve o texto das que a pessoa abriu:
--   1ª dica: quando quiser · 2ª: depois de 1 tentativa · 3ª: depois de 3 tentativas.
-- Lição concluída mostra todas. Sem conta, só a 1ª das trilhas abertas a visitantes.
--
-- `record_lesson_attempt` passa a considerar a dica entregue pelo servidor na regra que já
-- existia (3ª dica vale metade do XP; emblema para quem resolve sem dica). É a única
-- diferença em relação à versão de `20261229000002`.
--
-- Aditivo. Para desfazer: DROP de `get_lesson_hints`, reaplicar `record_lesson_attempt` de
-- `20261229000002` e, por último, DROP da coluna `hints_opened`.
-- ==============================================================================

ALTER TABLE public.user_lesson_progress
  ADD COLUMN IF NOT EXISTS hints_opened SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE public.user_lesson_progress
  DROP CONSTRAINT IF EXISTS chk_user_lesson_progress_hints_opened;
ALTER TABLE public.user_lesson_progress
  ADD CONSTRAINT chk_user_lesson_progress_hints_opened CHECK (hints_opened BETWEEN 0 AND 3);

CREATE OR REPLACE FUNCTION public.get_lesson_hints(
  p_lesson_id UUID,
  p_open_level SMALLINT DEFAULT NULL
)
RETURNS TABLE (
  hint_level SMALLINT,
  title TEXT,
  -- NULL enquanto a dica não foi aberta.
  content TEXT,
  -- Tentativas que faltam para poder abrir; NULL quando falta ter conta.
  attempts_needed INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_lesson public.lessons%ROWTYPE;
  v_opened INTEGER := 0;
  v_attempts INTEGER := 0;
  v_completed BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_lesson FROM public.lessons l WHERE l.id = p_lesson_id AND l.is_published;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Mesma regra de quem pode enviar solução: trilha liberada ou duelo aberto na lição.
  IF NOT EXISTS (
    SELECT 1 FROM public._track_unlock_states(v_user_id) s
    WHERE s.track_id = v_lesson.track_id AND s.is_unlocked
  ) AND NOT EXISTS (
    SELECT 1 FROM public.code_duels d
    WHERE d.lesson_id = p_lesson_id
      AND v_user_id IN (d.challenger_id, d.opponent_id)
      AND d.status IN ('pending', 'active')
  ) THEN
    RETURN;
  END IF;

  SELECT ulp.hints_opened, ulp.attempts_count, ulp.status = 'completed'
  INTO v_opened, v_attempts, v_completed
  FROM public.user_lesson_progress ulp
  WHERE ulp.user_id = v_user_id AND ulp.lesson_id = p_lesson_id;
  v_opened := COALESCE(v_opened, 0);
  v_attempts := COALESCE(v_attempts, 0);
  v_completed := COALESCE(v_completed, FALSE);

  IF p_open_level IS NOT NULL AND p_open_level > v_opened AND NOT v_completed THEN
    IF p_open_level NOT BETWEEN 1 AND 3
       OR p_open_level > v_opened + 1
       OR v_attempts < (ARRAY[0, 1, 3])[p_open_level]
       OR (v_user_id IS NULL AND p_open_level > 1) THEN
      RAISE EXCEPTION 'LESSON_HINT_LOCKED' USING ERRCODE = 'P0001';
    END IF;
    v_opened := p_open_level;
    IF v_user_id IS NOT NULL THEN
      INSERT INTO public.user_lesson_progress AS ulp (user_id, lesson_id, status, hints_opened)
      VALUES (v_user_id, p_lesson_id, 'in_progress', p_open_level)
      ON CONFLICT (user_id, lesson_id) DO UPDATE
        SET hints_opened = GREATEST(ulp.hints_opened, EXCLUDED.hints_opened);
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    h.lvl::SMALLINT,
    h.item ->> 'title',
    CASE WHEN v_completed OR h.lvl <= v_opened THEN h.item ->> 'content' END,
    CASE
      WHEN v_user_id IS NULL AND h.lvl > 1 THEN NULL
      WHEN v_completed THEN 0
      ELSE GREATEST((ARRAY[0, 1, 3])[h.lvl] - v_attempts, 0)
    END
  FROM (
    SELECT (item ->> 'level')::INTEGER AS lvl, item
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(v_lesson.hints) = 'array' THEN v_lesson.hints ELSE '[]'::JSONB END
    ) item
    WHERE item ->> 'level' IN ('1', '2', '3')
      AND COALESCE(item ->> 'content', '') <> ''
  ) h
  ORDER BY h.lvl;
END;
$$;
REVOKE ALL ON FUNCTION public.get_lesson_hints(UUID, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_lesson_hints(UUID, SMALLINT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_lesson_attempt(p_lesson_id uuid, p_code text, p_passed boolean, p_passed_cases integer, p_total_cases integer, p_execution_ms integer DEFAULT 0, p_hint_level_used smallint DEFAULT 0, p_failed_case_ids text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_lesson public.lessons%ROWTYPE;
  v_track public.tracks%ROWTYPE;
  v_progress public.user_lesson_progress%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_already_completed BOOLEAN := FALSE;
  v_effective_hint SMALLINT := LEAST(GREATEST(COALESCE(p_hint_level_used, 0), 0), 3);
  v_xp_earned INTEGER := 0;
  v_new_status VARCHAR(20);
  v_completed_at TIMESTAMPTZ;
  v_attempts_count INTEGER := 1;
  v_new_xp_total INTEGER := 0;
  v_new_streak INTEGER := 0;
  v_today DATE := public.study_day();
  v_badges TEXT[] := '{}';
  v_new_badges TEXT[] := '{}';
  v_total_in_track INTEGER := 0;
  v_completed_in_track INTEGER := 0;
  v_track_badge TEXT;
  v_clean_failed_ids TEXT[] := COALESCE(p_failed_case_ids, '{}');
  v_expected_cases INTEGER := 0;
  v_review JSONB;
  v_total_passed_reviews INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para registrar tentativa.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_lesson
  FROM public.lessons
  WHERE id = p_lesson_id
    AND is_published = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lição não encontrada ou não publicada.'
      USING ERRCODE = 'P0002';
  END IF;

  IF jsonb_typeof(v_lesson.test_cases) = 'array' THEN
    v_expected_cases := jsonb_array_length(v_lesson.test_cases);
  END IF;

  IF COALESCE(p_passed, FALSE) THEN
    IF (v_expected_cases > 0 AND (
         COALESCE(p_total_cases, 0) <> v_expected_cases
         OR COALESCE(p_passed_cases, 0) <> v_expected_cases
       ))
       OR COALESCE(cardinality(v_clean_failed_ids), 0) > 0
       OR char_length(btrim(COALESCE(p_code, ''))) < 10 THEN
      RAISE EXCEPTION 'Submissão inconsistente para conclusão da lição.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT *
  INTO v_track
  FROM public.tracks
  WHERE id = v_lesson.track_id;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil do usuário não encontrado.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_progress
  FROM public.user_lesson_progress
  WHERE user_id = v_user_id
    AND lesson_id = p_lesson_id
  FOR UPDATE;

  IF FOUND AND v_progress.status = 'completed' THEN
    v_already_completed := TRUE;
  END IF;

  -- A dica que o servidor entregou conta, mesmo que o cliente diga que não usou.
  IF NOT v_already_completed THEN
    v_effective_hint := GREATEST(v_effective_hint, v_progress.hints_opened);
  END IF;

  IF p_passed AND NOT v_already_completed THEN
    IF v_effective_hint >= 3 THEN
      v_xp_earned := GREATEST(1, FLOOR(v_lesson.xp_reward * 0.5)::INTEGER);
    ELSE
      v_xp_earned := v_lesson.xp_reward;
    END IF;
  END IF;

  INSERT INTO public.exercise_submissions (
    user_id,
    lesson_id,
    code,
    passed,
    passed_cases,
    total_cases,
    execution_ms,
    hint_level_used,
    xp_earned,
    failed_case_ids
  )
  VALUES (
    v_user_id,
    p_lesson_id,
    LEFT(COALESCE(p_code, ''), 50000),
    COALESCE(p_passed, FALSE),
    GREATEST(COALESCE(p_passed_cases, 0), 0),
    GREATEST(COALESCE(p_total_cases, 0), 0),
    GREATEST(COALESCE(p_execution_ms, 0), 0),
    v_effective_hint,
    v_xp_earned,
    v_clean_failed_ids
  );

  IF v_already_completed OR p_passed THEN
    v_new_status := 'completed';
    v_completed_at := COALESCE(v_progress.completed_at, NOW());
  ELSE
    v_new_status := 'in_progress';
    v_completed_at := NULL;
  END IF;

  IF v_progress.user_id IS NOT NULL THEN
    v_attempts_count := v_progress.attempts_count + 1;
    UPDATE public.user_lesson_progress
    SET
      status = v_new_status,
      best_code = CASE
        WHEN p_passed OR v_progress.best_code IS NULL THEN LEFT(COALESCE(p_code, ''), 50000)
        ELSE v_progress.best_code
      END,
      attempts_count = v_attempts_count,
      max_hint_level_used = GREATEST(v_progress.max_hint_level_used, v_effective_hint),
      xp_awarded = GREATEST(v_progress.xp_awarded, v_xp_earned),
      completed_at = v_completed_at,
      last_attempt_at = NOW(),
      updated_at = NOW()
    WHERE user_id = v_user_id
      AND lesson_id = p_lesson_id;
  ELSE
    v_attempts_count := 1;
    INSERT INTO public.user_lesson_progress (
      user_id,
      lesson_id,
      status,
      best_code,
      attempts_count,
      max_hint_level_used,
      xp_awarded,
      completed_at,
      last_attempt_at
    )
    VALUES (
      v_user_id,
      p_lesson_id,
      v_new_status,
      LEFT(COALESCE(p_code, ''), 50000),
      1,
      v_effective_hint,
      v_xp_earned,
      v_completed_at,
      NOW()
    );
  END IF;

  -- Agenda próxima revisão espaçada com base na tentativa atual
  v_review := public._upsert_lesson_review_internal(
    v_user_id,
    p_lesson_id,
    COALESCE(p_passed, FALSE),
    v_effective_hint,
    NOW()
  );

  v_new_xp_total := COALESCE(v_profile.xp_total, 0) + v_xp_earned;
  v_new_streak := COALESCE(v_profile.current_streak, 0);
  v_badges := COALESCE(v_profile.badges, '{}');

  IF p_passed AND NOT v_already_completed THEN
    IF v_profile.last_activity_date IS NULL THEN
      v_new_streak := 1;
    ELSIF v_profile.last_activity_date >= v_today THEN
      v_new_streak := GREATEST(v_new_streak, 1);
    ELSIF v_profile.last_activity_date = (v_today - INTERVAL '1 day')::DATE THEN
      v_new_streak := v_new_streak + 1;
    ELSE
      v_new_streak := 1;
    END IF;

    IF NOT ('first_lesson' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'first_lesson');
      v_new_badges := array_append(v_new_badges, 'first_lesson');
    END IF;

    IF v_effective_hint = 0 AND NOT ('no_hint_solver' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'no_hint_solver');
      v_new_badges := array_append(v_new_badges, 'no_hint_solver');
    END IF;

    IF v_new_streak >= 3 AND NOT ('streak_3' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'streak_3');
      v_new_badges := array_append(v_new_badges, 'streak_3');
    END IF;

    IF v_new_streak >= 7 AND NOT ('daily_streak_7' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'daily_streak_7');
      v_new_badges := array_append(v_new_badges, 'daily_streak_7');
    END IF;

    SELECT COUNT(*)
    INTO v_total_in_track
    FROM public.lessons
    WHERE track_id = v_lesson.track_id
      AND is_published = TRUE;

    SELECT COUNT(*)
    INTO v_completed_in_track
    FROM public.user_lesson_progress ulp
    JOIN public.lessons l ON l.id = ulp.lesson_id
    WHERE ulp.user_id = v_user_id
      AND ulp.status = 'completed'
      AND l.track_id = v_lesson.track_id
      AND l.is_published = TRUE;

    v_track_badge := CASE
      WHEN v_track.slug IN ('fundamentos-python', 'python-na-pratica') THEN 'python_fundamentals_complete'
      ELSE 'js_fundamentals_complete'
    END;

    IF v_total_in_track > 0
      AND v_completed_in_track >= v_total_in_track
      AND NOT (v_track_badge = ANY(v_badges))
    THEN
      v_badges := array_append(v_badges, v_track_badge);
      v_new_badges := array_append(v_new_badges, v_track_badge);
    END IF;
  END IF;

  IF p_passed THEN
    SELECT COALESCE(SUM(lr.reviews_passed), 0)::INTEGER
    INTO v_total_passed_reviews
    FROM public.lesson_reviews lr
    WHERE lr.user_id = v_user_id;

    IF v_total_passed_reviews >= 5 AND NOT ('memory_keeper' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'memory_keeper');
      v_new_badges := array_append(v_new_badges, 'memory_keeper');
    END IF;
  END IF;

  IF (p_passed AND NOT v_already_completed) OR cardinality(v_new_badges) > 0 THEN
    BEGIN
      PERFORM set_config('codit.profile_rpc', '1', true);

      UPDATE public.profiles
      SET
        xp_total = v_new_xp_total,
        current_streak = v_new_streak,
        last_activity_date = CASE
          WHEN p_passed AND NOT v_already_completed THEN v_today
          ELSE last_activity_date
        END,
        badges = v_badges,
        updated_at = NOW()
      WHERE id = v_user_id
      -- O gatilho de congelamento pode ter mantido a sequência.
      RETURNING current_streak INTO v_new_streak;

      PERFORM set_config('codit.profile_rpc', '', true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('codit.profile_rpc', '', true);
      RAISE;
    END;
  END IF;

  RETURN jsonb_build_object(
    'status', v_new_status,
    'already_completed', v_already_completed,
    'xp_earned', v_xp_earned,
    'xp_total', v_new_xp_total,
    'current_streak', v_new_streak,
    'badges', to_jsonb(v_badges),
    'newly_unlocked_badges', to_jsonb(v_new_badges),
    'attempts_count', v_attempts_count,
    'completed_at', v_completed_at,
    'review', v_review
  );
END;
$function$;

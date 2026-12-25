-- ==============================================================================
-- Codit — O dia de estudo passa a virar à meia-noite de Brasília.
--
-- Antes virava à meia-noite UTC (21h em Brasília): quem estudava segunda às 20h e
-- terça às 22h perdia a sequência, embora tivesse estudado nos dois dias, e o app
-- avisava que a sequência "fecha à meia-noite". Vale para sequência, desafio diário,
-- dupla e lembrete.
--
-- Também: com um congelamento usado, as funções devolviam "1 dia" embora o perfil
-- guardasse a sequência inteira; e a sequência perdida continuava aparecendo no
-- perfil e no ranking até a pessoa voltar a estudar.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.study_day()
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE;
$$;

REVOKE ALL ON FUNCTION public.study_day() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.study_day() TO anon, authenticated, service_role;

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

CREATE OR REPLACE FUNCTION public.complete_daily_challenge(p_lesson_id uuid, p_code text, p_passed boolean, p_passed_cases integer, p_total_cases integer, p_execution_ms integer DEFAULT 0, p_hint_level_used smallint DEFAULT 0, p_failed_case_ids text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_today DATE := public.study_day();
  v_picked RECORD;
  v_lesson public.lessons%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_effective_hint SMALLINT := LEAST(GREATEST(COALESCE(p_hint_level_used, 0), 0), 3);
  v_clean_failed_ids TEXT[] := COALESCE(p_failed_case_ids, '{}');
  v_expected_cases INTEGER := 0;
  v_bonus_xp INTEGER := 0;
  v_inserted_date DATE;
  v_already_claimed BOOLEAN := FALSE;
  v_new_xp_total INTEGER := 0;
  v_new_streak INTEGER := 0;
  v_badges TEXT[] := '{}';
  v_new_badges TEXT[] := '{}';
  v_review JSONB;
  v_total_passed_reviews INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para concluir o desafio diário.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_picked
  FROM public._pick_daily_challenge_lesson_id(v_user_id, v_today)
  LIMIT 1;

  IF v_picked.lesson_id IS NULL OR v_picked.lesson_id <> p_lesson_id THEN
    RAISE EXCEPTION 'Esta lição não corresponde ao desafio diário de hoje.'
      USING ERRCODE = 'P0001';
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
      RAISE EXCEPTION 'Submissão inconsistente para conclusão do desafio diário.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil do usuário não encontrado.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Atualiza agenda de revisão espaçada mesmo em erro ou repetição
  v_review := public._upsert_lesson_review_internal(
    v_user_id,
    p_lesson_id,
    COALESCE(p_passed, FALSE),
    v_effective_hint,
    NOW()
  );

  v_new_xp_total := COALESCE(v_profile.xp_total, 0);
  v_new_streak := COALESCE(v_profile.current_streak, 0);
  v_badges := COALESCE(v_profile.badges, '{}');

  IF NOT COALESCE(p_passed, FALSE) THEN
    RETURN jsonb_build_object(
      'passed', FALSE,
      'challenge_date', v_today,
      'already_claimed', FALSE,
      'xp_earned', 0,
      'xp_total', v_new_xp_total,
      'current_streak', v_new_streak,
      'badges', to_jsonb(v_badges),
      'newly_unlocked_badges', to_jsonb(v_new_badges),
      'review', v_review
    );
  END IF;

  -- Bônus diário fixo: 25 XP (ou 15 XP se dica nível 3), limitado a 1x por dia de estudo
  v_bonus_xp := CASE WHEN v_effective_hint >= 3 THEN 15 ELSE 25 END;

  INSERT INTO public.daily_challenge_completions (
    user_id,
    challenge_date,
    lesson_id,
    xp_bonus,
    hint_level_used
  )
  VALUES (
    v_user_id,
    v_today,
    p_lesson_id,
    v_bonus_xp,
    v_effective_hint
  )
  ON CONFLICT (user_id, challenge_date) DO NOTHING
  RETURNING challenge_date INTO v_inserted_date;

  IF v_inserted_date IS NULL THEN
    v_already_claimed := TRUE;
    v_bonus_xp := 0;
  ELSE
    v_new_xp_total := v_new_xp_total + v_bonus_xp;

    IF v_profile.last_activity_date IS NULL THEN
      v_new_streak := 1;
    ELSIF v_profile.last_activity_date >= v_today THEN
      v_new_streak := GREATEST(v_new_streak, 1);
    ELSIF v_profile.last_activity_date = (v_today - INTERVAL '1 day')::DATE THEN
      v_new_streak := v_new_streak + 1;
    ELSE
      v_new_streak := 1;
    END IF;

    IF NOT ('daily_challenger' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'daily_challenger');
      v_new_badges := array_append(v_new_badges, 'daily_challenger');
    END IF;

    IF v_new_streak >= 3 AND NOT ('streak_3' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'streak_3');
      v_new_badges := array_append(v_new_badges, 'streak_3');
    END IF;

    IF v_new_streak >= 7 AND NOT ('daily_streak_7' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'daily_streak_7');
      v_new_badges := array_append(v_new_badges, 'daily_streak_7');
    END IF;

    SELECT COALESCE(SUM(lr.reviews_passed), 0)::INTEGER
    INTO v_total_passed_reviews
    FROM public.lesson_reviews lr
    WHERE lr.user_id = v_user_id;

    IF v_total_passed_reviews >= 5 AND NOT ('memory_keeper' = ANY(v_badges)) THEN
      v_badges := array_append(v_badges, 'memory_keeper');
      v_new_badges := array_append(v_new_badges, 'memory_keeper');
    END IF;

    BEGIN
      PERFORM set_config('codit.profile_rpc', '1', true);

      UPDATE public.profiles
      SET
        xp_total = v_new_xp_total,
        current_streak = v_new_streak,
        last_activity_date = v_today,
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
    'passed', TRUE,
    'challenge_date', v_today,
    'already_claimed', v_already_claimed,
    'xp_earned', v_bonus_xp,
    'xp_total', v_new_xp_total,
    'current_streak', v_new_streak,
    'badges', to_jsonb(v_badges),
    'newly_unlocked_badges', to_jsonb(v_new_badges),
    'review', v_review
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_daily_challenge(p_date date DEFAULT ((now() AT TIME ZONE 'UTC'::text))::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_date DATE := COALESCE(p_date, public.study_day());
  v_picked RECORD;
  v_lesson public.lessons%ROWTYPE;
  v_track public.tracks%ROWTYPE;
  v_completion public.daily_challenge_completions%ROWTYPE;
  v_completed_today BOOLEAN := FALSE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória para obter o desafio diário.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_picked
  FROM public._pick_daily_challenge_lesson_id(v_user_id, v_date)
  LIMIT 1;

  IF v_picked.lesson_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT *
  INTO v_lesson
  FROM public.lessons
  WHERE id = v_picked.lesson_id;

  SELECT *
  INTO v_track
  FROM public.tracks
  WHERE id = v_lesson.track_id;

  SELECT *
  INTO v_completion
  FROM public.daily_challenge_completions
  WHERE user_id = v_user_id
    AND challenge_date = v_date;

  v_completed_today := FOUND;

  RETURN jsonb_build_object(
    'challenge_date', v_date,
    'user_level', v_picked.user_level,
    'xp_bonus', 25,
    'completed_today', v_completed_today,
    'completed_at', CASE WHEN v_completed_today THEN v_completion.completed_at ELSE NULL END,
    'xp_awarded_today', CASE WHEN v_completed_today THEN v_completion.xp_bonus ELSE 0 END,
    'track_title', v_track.title,
    'track_slug', v_track.slug,
    'lesson', jsonb_build_object(
      'id', v_lesson.id,
      'track_id', v_lesson.track_id,
      'slug', v_lesson.slug,
      'title', v_lesson.title,
      'summary', v_lesson.summary,
      'content_md', v_lesson.content_md,
      'starter_code', v_lesson.starter_code,
      'language', v_lesson.language,
      'difficulty', COALESCE(v_lesson.difficulty, 'beginner'),
      'order_index', v_lesson.order_index,
      'xp_reward', v_lesson.xp_reward,
      'test_cases', v_lesson.test_cases,
      'is_published', v_lesson.is_published,
      'created_at', v_lesson.created_at,
      'updated_at', v_lesson.updated_at
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_streak_pairs()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_today DATE := public.study_day();
  v_my_day DATE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autenticação obrigatória.' USING ERRCODE = '42501';
  END IF;

  SELECT p.last_activity_date INTO v_my_day FROM public.profiles p WHERE p.id = v_uid;

  RETURN COALESCE((
    SELECT jsonb_agg(row_data ORDER BY sort_status, sort_streak DESC, sort_created)
    FROM (
      SELECT
        CASE sp.status WHEN 'pending' THEN 0 ELSE 1 END AS sort_status,
        sp.current_streak AS sort_streak,
        sp.created_at AS sort_created,
        jsonb_build_object(
          'id', sp.id,
          'status', sp.status,
          'invited_by_me', sp.invited_by = v_uid,
          'current_streak', CASE
            WHEN sp.last_both_date IS NOT NULL AND sp.last_both_date >= v_today - 1
              THEN sp.current_streak
            ELSE 0
          END,
          'best_streak', sp.best_streak,
          'last_both_date', sp.last_both_date,
          'me_today', v_my_day IS NOT NULL AND v_my_day >= v_today,
          'partner_today', partner.last_activity_date IS NOT NULL
            AND partner.last_activity_date >= v_today,
          'partner', jsonb_build_object(
            'id', pp.id,
            'username', pp.username,
            'full_name', pp.full_name,
            'avatar_url', pp.avatar_url
          )
        ) AS row_data
      FROM public.streak_pairs sp
      JOIN public.profiles partner
        ON partner.id = CASE WHEN sp.user_a = v_uid THEN sp.user_b ELSE sp.user_a END
      JOIN public.public_profiles pp ON pp.id = partner.id
      WHERE (sp.user_a = v_uid OR sp.user_b = v_uid)
        AND NOT public.are_users_blocked(v_uid, partner.id)
    ) rows_
  ), '[]'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_study_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_now TIMESTAMP := NOW() AT TIME ZONE 'UTC';
  v_yesterday DATE := public.study_day() - 1;
  v_row RECORD;
  v_local TIMESTAMP;
  v_local_date DATE;
  v_local_min INTEGER;
  v_target_min INTEGER;
  v_count INTEGER := 0;
BEGIN
  FOR v_row IN
    SELECT r.user_id, r.local_time, r.tz_offset_minutes, r.last_sent_on, p.current_streak
    FROM public.study_reminder_prefs r
    JOIN public.profiles p ON p.id = r.user_id
    WHERE r.enabled
      AND p.current_streak > 0
      AND p.last_activity_date = v_yesterday
  LOOP
    v_local := v_now + make_interval(mins => v_row.tz_offset_minutes);
    v_local_date := v_local::DATE;
    v_local_min := EXTRACT(HOUR FROM v_local)::INTEGER * 60 + EXTRACT(MINUTE FROM v_local)::INTEGER;
    v_target_min := EXTRACT(HOUR FROM v_row.local_time)::INTEGER * 60 + EXTRACT(MINUTE FROM v_row.local_time)::INTEGER;

    IF (v_row.last_sent_on IS NULL OR v_row.last_sent_on < v_local_date)
       AND v_local_min >= v_target_min
       AND v_local_min < v_target_min + 120 THEN
      -- Sub-bloco por linha: um erro numa pessoa não impede o lembrete das outras.
      BEGIN
      PERFORM public.enqueue_user_notification(
        v_row.user_id,
        NULL,
        'streak',
        'streaks',
        'Proteja sua sequência de ' || v_row.current_streak || CASE WHEN v_row.current_streak = 1 THEN ' dia' ELSE ' dias' END,
        'Complete uma lição hoje no Codit para manter sua sequência ativa.',
        '/trilhas',
        'study-reminder:' || v_local_date::TEXT
      );
      UPDATE public.study_reminder_prefs SET last_sent_on = v_local_date WHERE user_id = v_row.user_id;
      v_count := v_count + 1;
      EXCEPTION WHEN OTHERS THEN
        CONTINUE;
      END;
    END IF;
  END LOOP;

  RETURN v_count;
END;
$function$;

-- Zera a sequência que não dá mais para recuperar: um congelamento cobre um dia
-- perdido, então dois dias inteiros sem estudar encerram a sequência.
CREATE OR REPLACE FUNCTION public.expire_broken_streaks()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  PERFORM set_config('codit.profile_rpc', '1', true);
  UPDATE public.profiles
  SET current_streak = 0
  WHERE current_streak > 0
    AND last_activity_date < public.study_day() - 2;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('codit.profile_rpc', '', true);
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_broken_streaks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_broken_streaks() TO service_role;

-- 00:10 em Brasília.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'codit-expire-streaks';
    PERFORM cron.schedule(
      'codit-expire-streaks',
      '10 3 * * *',
      'SELECT public.expire_broken_streaks()'
    );
  END IF;
END
$$;

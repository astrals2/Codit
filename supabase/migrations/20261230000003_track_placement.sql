-- =============================================================================
-- Nivelamento: quem já sabe o conteúdo abre o próximo nível sem refazer lições
-- =============================================================================
-- Usa as mesmas questões e a mesma nota mínima da mini prova (80%), corrigidas
-- no servidor. Diferenças de propósito:
--   * a tentativa fica em track_placement_attempts, fora de track_exam_attempts:
--     não conclui a trilha, não dá XP, emblema, certificado nem atividade;
--   * nunca devolve gabarito, nem na aprovação: a mini prova final usa as mesmas
--     questões e continua valendo para o certificado;
--   * só vale para trilha pública com prova, iniciante ou já liberada: para
--     chegar à avançada, a pessoa prova um nível de cada vez.
-- Passar no nivelamento de qualquer trilha também dispensa o tutorial.
--
-- Aditiva. Desfazer: recriar public._track_unlock_states como está em
-- 20261217000001, depois DROP FUNCTION get_track_placement(UUID),
-- submit_track_placement(UUID, INTEGER[]), _track_placement_retry_after(UUID, UUID)
-- e DROP TABLE track_placement_attempts. Quem abriu nível só pelo nivelamento e
-- ainda não começou nenhuma lição volta a ver o cadeado; progresso não se perde.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.track_placement_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL
    CONSTRAINT fk_track_placement_attempts_user REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id UUID NOT NULL
    CONSTRAINT fk_track_placement_attempts_track REFERENCES public.tracks(id) ON DELETE CASCADE,
  score SMALLINT NOT NULL CONSTRAINT chk_track_placement_attempts_score CHECK (score >= 0),
  total SMALLINT NOT NULL CONSTRAINT chk_track_placement_attempts_total CHECK (total > 0 AND score <= total),
  passed BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_track_placement_attempts_user_track
  ON public.track_placement_attempts (user_id, track_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_track_placement_attempts_track
  ON public.track_placement_attempts (track_id);

ALTER TABLE public.track_placement_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS track_placement_attempts_select_own ON public.track_placement_attempts;
CREATE POLICY track_placement_attempts_select_own ON public.track_placement_attempts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE public.track_placement_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.track_placement_attempts TO authenticated;

-- Mesma função de 20261217000001, com o nivelamento contando para abrir níveis.
CREATE OR REPLACE FUNCTION public._track_unlock_states(p_user_id UUID)
RETURNS TABLE (
  track_id UUID,
  is_unlocked BOOLEAN,
  lock_reason TEXT,
  lessons_total INTEGER,
  lessons_completed INTEGER,
  exam_question_count INTEGER,
  exam_passed BOOLEAN,
  exam_best_score INTEGER,
  is_completed BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH visible AS (
    SELECT t.id AS tid, t.language AS lang, t.difficulty AS diff,
           COALESCE(t.category, '') AS cat, t.classroom_id AS room
    FROM public.tracks t
    WHERE t.is_published
      AND (
        t.classroom_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.classroom_members m
          WHERE m.classroom_id = t.classroom_id AND m.user_id = p_user_id
        )
        OR EXISTS (
          SELECT 1 FROM public.classrooms c
          WHERE c.id = t.classroom_id AND c.owner_id = p_user_id
        )
      )
  ),
  lesson_stats AS (
    SELECT l.track_id AS tid,
           COUNT(*)::INTEGER AS total,
           (COUNT(*) FILTER (WHERE ulp.status = 'completed'))::INTEGER AS done,
           COUNT(ulp.lesson_id)::INTEGER AS touched
    FROM public.lessons l
    LEFT JOIN public.user_lesson_progress ulp
      ON ulp.lesson_id = l.id AND ulp.user_id = p_user_id
    WHERE l.is_published
    GROUP BY l.track_id
  ),
  exam_stats AS (
    SELECT q.track_id AS tid, COUNT(*)::INTEGER AS questions
    FROM public.track_exam_questions q
    WHERE q.is_published
    GROUP BY q.track_id
  ),
  attempt_stats AS (
    SELECT a.track_id AS tid, BOOL_OR(a.passed) AS passed, MAX(a.score)::INTEGER AS best
    FROM public.track_exam_attempts a
    WHERE a.user_id = p_user_id
    GROUP BY a.track_id
  ),
  -- Nivelamento aprovado: prova que o conteúdo é conhecido, sem concluir a trilha.
  placed AS (
    SELECT DISTINCT p.track_id AS tid
    FROM public.track_placement_attempts p
    WHERE p.user_id = p_user_id AND p.passed
  ),
  base AS (
    SELECT v.tid, v.lang, v.diff, v.cat, v.room,
           COALESCE(ls.total, 0) AS total,
           COALESCE(ls.done, 0) AS done,
           COALESCE(ls.touched, 0) AS touched,
           COALESCE(es.questions, 0) AS questions,
           COALESCE(ats.passed, FALSE) AS passed,
           ats.best AS best,
           (
             COALESCE(ls.total, 0) > 0
             AND COALESCE(ls.done, 0) = COALESCE(ls.total, 0)
             AND (COALESCE(es.questions, 0) = 0 OR COALESCE(ats.passed, FALSE))
           ) AS completed,
           (pl.tid IS NOT NULL) AS placed,
           EXISTS (
             SELECT 1
             FROM public.classroom_assignments ca
             JOIN public.classroom_members m
               ON m.classroom_id = ca.classroom_id AND m.user_id = p_user_id
             WHERE ca.track_id = v.tid
           ) AS assigned
    FROM visible v
    LEFT JOIN lesson_stats ls ON ls.tid = v.tid
    LEFT JOIN exam_stats es ON es.tid = v.tid
    LEFT JOIN attempt_stats ats ON ats.tid = v.tid
    LEFT JOIN placed pl ON pl.tid = v.tid
  ),
  flags AS (
    SELECT
      (p_user_id IS NOT NULL AND p_user_id = auth.uid() AND public.is_staff()) AS staff,
      (
        NOT EXISTS (SELECT 1 FROM base b WHERE b.cat = 'tutorial' AND b.total > 0)
        OR EXISTS (SELECT 1 FROM base b WHERE b.cat = 'tutorial' AND b.completed)
        OR EXISTS (SELECT 1 FROM base b WHERE b.placed)
      ) AS tutorial_done
  ),
  -- Por linguagem e nível: existe trilha (fora tutorial/turma)? O aluno concluiu alguma?
  levels AS (
    SELECT b.lang, b.diff, BOOL_OR(b.total > 0) AS available, BOOL_OR(b.completed OR b.placed) AS done
    FROM base b
    WHERE b.cat <> 'tutorial' AND b.room IS NULL
    GROUP BY b.lang, b.diff
  ),
  decided AS (
    SELECT b.*,
      CASE
        WHEN f.staff OR b.cat = 'tutorial' OR b.room IS NOT NULL OR b.assigned OR b.touched > 0
          THEN NULL
        WHEN b.diff = 'beginner'
          THEN CASE WHEN f.tutorial_done THEN NULL ELSE 'tutorial' END
        WHEN b.diff IN ('intermediate', 'advanced') THEN
          CASE
            WHEN COALESCE(prev.available, FALSE) THEN
              CASE WHEN prev.done THEN NULL ELSE 'previous_level' END
            -- Linguagem sem trilha no nível anterior: vale o nível antes dele...
            WHEN b.diff = 'advanced' AND COALESCE(beg.available, FALSE) THEN
              CASE WHEN beg.done THEN NULL ELSE 'previous_level' END
            -- ...e, sem nenhum nível abaixo, basta o tutorial.
            WHEN f.tutorial_done THEN NULL
            ELSE 'tutorial'
          END
        ELSE NULL
      END AS reason
    FROM base b
    CROSS JOIN flags f
    LEFT JOIN levels prev
      ON prev.lang = b.lang
     AND prev.diff = CASE WHEN b.diff = 'advanced' THEN 'intermediate' ELSE 'beginner' END
    LEFT JOIN levels beg
      ON beg.lang = b.lang AND beg.diff = 'beginner'
  )
  SELECT d.tid, d.reason IS NULL, d.reason, d.total, d.done, d.questions, d.passed, d.best, d.completed
  FROM decided d;
$$;

REVOKE ALL ON FUNCTION public._track_unlock_states(UUID) FROM PUBLIC, anon, authenticated;

-- Espera crescente após reprovações seguidas nas últimas 24 h (1 min até 1 h).
CREATE OR REPLACE FUNCTION public._track_placement_retry_after(p_user_id UUID, p_track_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN f.until_at > NOW() THEN f.until_at END
  FROM (
    SELECT MAX(a.created_at)
             + make_interval(secs => LEAST(60 * power(2, LEAST(COUNT(*), 7) - 1), 3600)) AS until_at
    FROM public.track_placement_attempts a
    WHERE a.user_id = p_user_id
      AND a.track_id = p_track_id
      AND NOT a.passed
      AND a.created_at > NOW() - INTERVAL '24 hours'
    HAVING COUNT(*) > 0
  ) f;
$$;
REVOKE ALL ON FUNCTION public._track_placement_retry_after(UUID, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_track_placement(p_track_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_state RECORD;
  v_open BOOLEAN;
  v_best INTEGER;
  v_attempts INTEGER;
  v_passed BOOLEAN;
  v_questions JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para fazer o nivelamento.' USING ERRCODE = '42501';
  END IF;

  SELECT s.*, t.classroom_id, t.difficulty INTO v_state
  FROM public._track_unlock_states(v_uid) s
  JOIN public.tracks t ON t.id = s.track_id
  WHERE s.track_id = p_track_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trilha não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT MAX(a.score)::INTEGER, COUNT(*)::INTEGER, COALESCE(BOOL_OR(a.passed), FALSE)
  INTO v_best, v_attempts, v_passed
  FROM public.track_placement_attempts a
  WHERE a.user_id = v_uid AND a.track_id = p_track_id;

  v_open := v_state.classroom_id IS NULL
    AND (v_state.is_unlocked OR v_state.difficulty = 'beginner');

  IF v_open AND NOT v_passed THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'position', q.position,
      'prompt', q.prompt,
      'code', q.code,
      'code_language', q.code_language,
      'options', q.options
    ) ORDER BY q.position), '[]'::jsonb)
    INTO v_questions
    FROM public.track_exam_questions q
    WHERE q.track_id = p_track_id AND q.is_published;
  END IF;

  RETURN jsonb_build_object(
    'track_id', p_track_id,
    'is_unlocked', v_open,
    'lessons_total', v_state.lessons_total,
    'lessons_completed', v_state.lessons_completed,
    'question_count', v_state.exam_question_count,
    'pass_score', CEIL(v_state.exam_question_count * 0.8)::INTEGER,
    'passed', v_passed,
    'best_score', v_best,
    'attempts', v_attempts,
    'retry_after', CASE WHEN v_passed THEN NULL
      ELSE public._track_placement_retry_after(v_uid, p_track_id) END,
    'questions', v_questions
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_track_placement(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_track_placement(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_track_placement(p_track_id UUID, p_answers INTEGER[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_state RECORD;
  v_total INTEGER;
  v_score INTEGER;
  v_invalid INTEGER;
  v_pass_score INTEGER;
  v_passed BOOLEAN;
  v_before UUID[];
  v_unlocked JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Entre na sua conta para fazer o nivelamento.' USING ERRCODE = '42501';
  END IF;

  -- Um envio por vez por pessoa e trilha: dois envios juntos não furam a espera.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('placement:' || v_uid::TEXT || ':' || p_track_id::TEXT, 0)
  );

  SELECT s.*, t.classroom_id, t.difficulty INTO v_state
  FROM public._track_unlock_states(v_uid) s
  JOIN public.tracks t ON t.id = s.track_id
  WHERE s.track_id = p_track_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Trilha não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF v_state.classroom_id IS NOT NULL
     OR NOT (v_state.is_unlocked OR v_state.difficulty = 'beginner') THEN
    RAISE EXCEPTION 'Faça antes o nivelamento do nível anterior.' USING ERRCODE = '42501';
  END IF;

  v_total := v_state.exam_question_count;
  IF v_total = 0 THEN
    RAISE EXCEPTION 'Esta trilha ainda não tem nivelamento.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.track_placement_attempts a
    WHERE a.user_id = v_uid AND a.track_id = p_track_id AND a.passed
  ) THEN
    RAISE EXCEPTION 'Você já passou neste nivelamento.' USING ERRCODE = 'P0001';
  END IF;
  IF public._track_placement_retry_after(v_uid, p_track_id) IS NOT NULL THEN
    RAISE EXCEPTION 'Tente de novo quando a espera acabar.' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(array_length(p_answers, 1), 0) <> v_total THEN
    RAISE EXCEPTION 'Responda todas as questões antes de enviar.' USING ERRCODE = '22023';
  END IF;

  SELECT
    COUNT(*) FILTER (
      WHERE p_answers[o.ord] IS NULL
         OR p_answers[o.ord] < 0
         OR p_answers[o.ord] >= jsonb_array_length(o.options)
    )::INTEGER,
    COUNT(*) FILTER (WHERE p_answers[o.ord] = o.correct_index)::INTEGER
  INTO v_invalid, v_score
  FROM (
    SELECT q.options, q.correct_index,
           ROW_NUMBER() OVER (ORDER BY q.position)::INTEGER AS ord
    FROM public.track_exam_questions q
    WHERE q.track_id = p_track_id AND q.is_published
  ) o;
  IF v_invalid > 0 THEN
    RAISE EXCEPTION 'Responda todas as questões antes de enviar.' USING ERRCODE = '22023';
  END IF;

  v_pass_score := CEIL(v_total * 0.8)::INTEGER;
  v_passed := v_score >= v_pass_score;

  SELECT COALESCE(array_agg(s.track_id), ARRAY[]::UUID[]) INTO v_before
  FROM public._track_unlock_states(v_uid) s
  WHERE s.is_unlocked;

  INSERT INTO public.track_placement_attempts (user_id, track_id, score, total, passed)
  VALUES (v_uid, p_track_id, v_score, v_total, v_passed);

  IF v_passed THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', t.id, 'slug', t.slug, 'title', t.title, 'difficulty', t.difficulty
    ) ORDER BY (t.language = own.language) DESC, t.order_index), '[]'::jsonb)
    INTO v_unlocked
    FROM public._track_unlock_states(v_uid) s
    JOIN public.tracks t ON t.id = s.track_id
    JOIN public.tracks own ON own.id = p_track_id
    WHERE s.is_unlocked AND NOT (s.track_id = ANY (v_before));
  END IF;

  RETURN jsonb_build_object(
    'score', v_score,
    'total', v_total,
    'pass_score', v_pass_score,
    'passed', v_passed,
    'review', '[]'::jsonb,
    'unlocked_tracks', v_unlocked,
    'retry_after', CASE WHEN v_passed THEN NULL
      ELSE public._track_placement_retry_after(v_uid, p_track_id) END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.submit_track_placement(UUID, INTEGER[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_track_placement(UUID, INTEGER[]) TO authenticated;

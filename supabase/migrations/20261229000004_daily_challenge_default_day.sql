-- ==============================================================================
-- Codit — O desafio mostrado é o mesmo que a conclusão aceita.
--
-- `complete_daily_challenge` já usa o dia de estudo de Brasília, mas o app pede o
-- desafio sem informar a data e o valor padrão ainda era o dia UTC: das 21h à
-- meia-noite aparecia o desafio de amanhã, e a resposta era recusada.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.get_daily_challenge(p_date date DEFAULT public.study_day())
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

-- Ativação e retorno do beta. Só totais: nenhum nome, e-mail ou identificador sai daqui.
-- Rode com acesso de administrador (painel SQL) e troque a data de início.
WITH beta AS (SELECT TIMESTAMPTZ '2027-01-04 00:00-03' AS starts_at),
people AS (
  SELECT profile.id, profile.created_at
  FROM public.profiles AS profile, beta
  WHERE profile.created_at >= beta.starts_at
    AND profile.role = 'student'
),
activity AS (
  SELECT user_id, created_at AS happened_at FROM public.learning_lesson_attempts
  UNION ALL SELECT user_id, created_at FROM public.sandbox_projects
  UNION ALL SELECT user_id, updated_at FROM public.sandbox_projects
  UNION ALL SELECT sender_id, created_at FROM public.chat_messages
),
steps AS (
  SELECT
    people.id,
    EXISTS (SELECT 1 FROM public.learning_lesson_attempts AS attempt WHERE attempt.user_id = people.id)
      OR EXISTS (SELECT 1 FROM public.sandbox_projects AS project WHERE project.user_id = people.id) AS ran_code,
    EXISTS (SELECT 1 FROM public.sandbox_projects AS project WHERE project.user_id = people.id) AS saved,
    EXISTS (
      SELECT 1 FROM public.friendships AS friendship
      WHERE friendship.status = 'accepted' AND people.id IN (friendship.requester_id, friendship.addressee_id)
    )
      OR EXISTS (
        SELECT 1 FROM public.sandbox_project_collaborators AS collaborator
        WHERE collaborator.status = 'accepted' AND people.id IN (collaborator.owner_id, collaborator.collaborator_id)
      )
      OR EXISTS (SELECT 1 FROM public.classroom_members AS member WHERE member.user_id = people.id) AS connected,
    EXISTS (
      SELECT 1 FROM activity
      WHERE activity.user_id = people.id
        AND activity.happened_at BETWEEN people.created_at + INTERVAL '1 day' AND people.created_at + INTERVAL '8 days'
    ) AS came_back,
    people.created_at < NOW() - INTERVAL '8 days' AS had_a_week
  FROM people
)
SELECT
  COUNT(*) AS contas,
  COUNT(*) FILTER (WHERE ran_code) AS rodaram_codigo,
  COUNT(*) FILTER (WHERE saved) AS salvaram,
  COUNT(*) FILTER (WHERE connected) AS trouxeram_alguem,
  COUNT(*) FILTER (WHERE had_a_week) AS contas_com_uma_semana,
  COUNT(*) FILTER (WHERE had_a_week AND came_back) AS voltaram
FROM steps;

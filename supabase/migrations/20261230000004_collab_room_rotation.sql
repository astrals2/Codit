-- ==============================================================================
-- Quem perde acesso a um projeto sai da sala ao vivo na hora.
--
-- O Realtime confere a permissão quando a pessoa entra no canal, não a cada mensagem.
-- Quem era removido, bloqueado ou desfazia a amizade continuava lendo e escrevendo no
-- projeto até a conexão terminar, se ignorasse o aviso do aplicativo.
--
-- Agora cada perda de acesso troca a sala do projeto: `codit:collab:<projeto>` passa a
-- `codit:collab:<projeto>:<sala>`. O servidor avisa a sala antiga, quem ainda tem acesso
-- pede o endereço novo e a sala antiga deixa de aceitar gente. Projeto que nunca removeu
-- ninguém continua no endereço de sempre, então versões antigas do aplicativo seguem
-- funcionando nele.
--
-- Aditivo. Para desfazer: DROP das 3 policies `codit_realtime_collab_*`, dos 3 gatilhos
-- `trg_*_rotate_collab_room`, das funções e da tabela deste arquivo.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.sandbox_project_collab_rooms (
  project_id UUID PRIMARY KEY,
  room UUID NOT NULL DEFAULT gen_random_uuid(),
  rotated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sandbox_project_collab_rooms_project_id
    FOREIGN KEY (project_id) REFERENCES public.sandbox_projects (id) ON DELETE CASCADE
);

-- Só as funções abaixo leem e escrevem: saber a sala não dá acesso a ela.
ALTER TABLE public.sandbox_project_collab_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sandbox_project_collab_rooms FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._collab_topic(p_project_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 'codit:collab:' || p_project_id::TEXT || COALESCE(
    (SELECT ':' || r.room::TEXT FROM public.sandbox_project_collab_rooms r WHERE r.project_id = p_project_id),
    ''
  );
$$;
REVOKE ALL ON FUNCTION public._collab_topic(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_project_collab_topic(p_project_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.can_collaborate_on_project(p_project_id, auth.uid()) THEN
    RAISE EXCEPTION 'COLLAB_ACCESS_ENDED' USING ERRCODE = '42501';
  END IF;
  RETURN public._collab_topic(p_project_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_project_collab_topic(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_project_collab_topic(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_join_collab_topic(p_topic TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.project_id IS NOT NULL
    AND p_topic = public._collab_topic(p.project_id)
    AND public.can_collaborate_on_project(p.project_id, auth.uid())
  FROM (SELECT public.try_parse_uuid(split_part(p_topic, ':', 3)) AS project_id) p;
$$;
REVOKE ALL ON FUNCTION public.can_join_collab_topic(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_join_collab_topic(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public._rotate_collab_room(p_project_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_topic TEXT := public._collab_topic(p_project_id);
BEGIN
  -- Projeto sendo apagado junto com os convites: não há sala para trocar.
  IF NOT EXISTS (SELECT 1 FROM public.sandbox_projects sp WHERE sp.id = p_project_id) THEN
    RETURN;
  END IF;

  INSERT INTO public.sandbox_project_collab_rooms AS r (project_id)
  VALUES (p_project_id)
  ON CONFLICT (project_id) DO UPDATE SET room = gen_random_uuid(), rotated_at = NOW();

  IF to_regprocedure('realtime.send(jsonb,text,text,boolean)') IS NOT NULL THEN
    BEGIN
      -- O endereço novo não vai no aviso: quem foi removido também o recebe.
      PERFORM realtime.send('{}'::JSONB, 'collab:room-changed', v_old_topic, TRUE);
    EXCEPTION WHEN OTHERS THEN
      -- Sem o aviso, cada cliente descobre ao reconectar. Tirar o acesso não pode falhar.
      NULL;
    END;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public._rotate_collab_room(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.on_collaborator_access_ended()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._rotate_collab_room(OLD.project_id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.on_collaborator_access_ended() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_collaborators_update_rotate_collab_room ON public.sandbox_project_collaborators;
CREATE TRIGGER trg_collaborators_update_rotate_collab_room
  AFTER UPDATE ON public.sandbox_project_collaborators
  FOR EACH ROW
  WHEN (
    OLD.status = 'accepted' AND OLD.revoked_at IS NULL
    AND (NEW.status <> 'accepted' OR NEW.revoked_at IS NOT NULL)
  )
  EXECUTE FUNCTION public.on_collaborator_access_ended();

DROP TRIGGER IF EXISTS trg_collaborators_delete_rotate_collab_room ON public.sandbox_project_collaborators;
CREATE TRIGGER trg_collaborators_delete_rotate_collab_room
  AFTER DELETE ON public.sandbox_project_collaborators
  FOR EACH ROW
  WHEN (OLD.status = 'accepted' AND OLD.revoked_at IS NULL)
  EXECUTE FUNCTION public.on_collaborator_access_ended();

-- Só amigos colaboram: desfazer a amizade tira o acesso sem mexer no convite.
CREATE OR REPLACE FUNCTION public.on_friendship_ended_rotate_collab()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._rotate_collab_room(c.project_id)
  FROM public.sandbox_project_collaborators c
  WHERE c.status = 'accepted'
    AND c.revoked_at IS NULL
    AND (
      (c.owner_id = OLD.requester_id AND c.collaborator_id = OLD.addressee_id)
      OR (c.owner_id = OLD.addressee_id AND c.collaborator_id = OLD.requester_id)
    );
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.on_friendship_ended_rotate_collab() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_friendships_rotate_collab_room ON public.friendships;
CREATE TRIGGER trg_friendships_rotate_collab_room
  AFTER DELETE ON public.friendships
  FOR EACH ROW
  WHEN (OLD.status = 'accepted')
  EXECUTE FUNCTION public.on_friendship_ended_rotate_collab();

DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    -- As políticas existentes liberam o endereço de 3 partes. Esta restringe: canal de
    -- colaboração só vale se for a sala atual do projeto.
    DROP POLICY IF EXISTS codit_realtime_collab_current_room ON realtime.messages;
    CREATE POLICY codit_realtime_collab_current_room
      ON realtime.messages
      AS RESTRICTIVE
      FOR ALL
      TO authenticated
      USING (
        split_part(realtime.topic(), ':', 2) <> 'collab'
        OR public.can_join_collab_topic(realtime.topic())
      )
      WITH CHECK (
        split_part(realtime.topic(), ':', 2) <> 'collab'
        OR public.can_join_collab_topic(realtime.topic())
      );

    DROP POLICY IF EXISTS codit_realtime_collab_room_select ON realtime.messages;
    CREATE POLICY codit_realtime_collab_room_select
      ON realtime.messages
      FOR SELECT
      TO authenticated
      USING (
        extension IN ('broadcast', 'presence')
        AND split_part(realtime.topic(), ':', 1) = 'codit'
        AND split_part(realtime.topic(), ':', 2) = 'collab'
        AND public.can_join_collab_topic(realtime.topic())
      );

    DROP POLICY IF EXISTS codit_realtime_collab_room_insert ON realtime.messages;
    CREATE POLICY codit_realtime_collab_room_insert
      ON realtime.messages
      FOR INSERT
      TO authenticated
      WITH CHECK (
        extension IN ('broadcast', 'presence')
        AND split_part(realtime.topic(), ':', 1) = 'codit'
        AND split_part(realtime.topic(), ':', 2) = 'collab'
        AND public.can_join_collab_topic(realtime.topic())
      );
  END IF;
END;
$$;

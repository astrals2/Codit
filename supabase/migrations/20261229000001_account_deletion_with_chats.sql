-- ==============================================================================
-- Codit — Excluir a conta de quem tem conversas, sem apagar o grupo dos outros.
--
-- Antes:
--   1. a exclusão falhava para quem já tinha aberto uma conversa, recebido uma
--      resposta ou aparecido num aviso: ao apagar o perfil, a chave estrangeira limpa
--      `added_by`, `reply_to_message_id` e `actor_id`, e os gatilhos que protegem
--      essas colunas recusavam a mudança;
--   2. o grupo inteiro sumia para todos quando quem criou excluía a conta;
--   3. o texto da pessoa continuava na prévia da lista e na mensagem fixada;
--   4. os anexos enviados nas conversas nunca saíam do Storage.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.guard_chat_message_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_is_edit_rpc BOOLEAN := COALESCE(current_setting('codit.chat_edit_rpc', true), '') = '1';
  -- Limpeza feita pela chave estrangeira: a mensagem citada já não existe.
  v_is_quote_cleanup BOOLEAN := (
    NEW.reply_to_message_id IS NULL
    AND current_user IN ('postgres', 'supabase_admin')
    AND NOT EXISTS (SELECT 1 FROM public.chat_messages m WHERE m.id = OLD.reply_to_message_id)
  );
BEGIN
  IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.message_type IS DISTINCT FROM OLD.message_type
     OR (
       NEW.reply_to_message_id IS DISTINCT FROM OLD.reply_to_message_id
       AND NOT v_is_quote_cleanup
     )
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Metadados imutáveis da mensagem não podem ser alterados.'
      USING ERRCODE = 'P0001';
  END IF;

  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
    RAISE EXCEPTION 'Não é permitido restaurar uma mensagem excluída.'
      USING ERRCODE = 'P0001';
  END IF;

  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    NEW.content := '[Mensagem removida]';
    NEW.metadata_json := '{}'::jsonb;
    RETURN NEW;
  END IF;

  IF OLD.deleted_at IS NOT NULL
     AND NEW.deleted_at IS NOT NULL
     AND NEW.content = '[Mensagem removida]'
     AND (
       COALESCE(auth.role(), '') = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin')
     ) THEN
    RETURN NEW;
  END IF;

  IF v_is_edit_rpc
     AND OLD.deleted_at IS NULL
     AND NEW.deleted_at IS NULL
     AND OLD.message_type = 'text'
     AND NEW.metadata_json IS NOT DISTINCT FROM OLD.metadata_json THEN
    RETURN NEW;
  END IF;

  IF NEW.content IS DISTINCT FROM OLD.content
     OR NEW.edited_at IS DISTINCT FROM OLD.edited_at
     OR NEW.metadata_json IS DISTINCT FROM OLD.metadata_json THEN
    RAISE EXCEPTION 'Conteúdo da mensagem não pode ser alterado.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

-- Solta o que os outros ainda usam antes de a cascata apagar o resto.
CREATE OR REPLACE FUNCTION public.release_profile_references()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous_chat_rpc TEXT := COALESCE(current_setting('codit.chat_rpc', true), '');
  v_group_id UUID;
  v_heir UUID;
BEGIN
  PERFORM set_config('codit.chat_rpc', '1', true);

  -- O aviso traz o nome da pessoa e leva até ela.
  DELETE FROM public.notifications WHERE actor_id = OLD.id;

  -- Conversa direta com uma pessoa só não serve a ninguém.
  DELETE FROM public.chat_conversations c
  WHERE c.kind = 'direct'
    AND EXISTS (
      SELECT 1
      FROM public.chat_conversation_members m
      WHERE m.conversation_id = c.id
        AND m.user_id = OLD.id
    );

  -- O grupo fica com quem continua nele: passa a administração e a autoria.
  FOR v_group_id IN
    SELECT c.id
    FROM public.chat_conversations c
    WHERE c.kind = 'group'
      AND (
        c.created_by = OLD.id
        OR EXISTS (
          SELECT 1
          FROM public.chat_conversation_members m
          WHERE m.conversation_id = c.id
            AND m.user_id = OLD.id
            AND m.role = 'owner'
            AND m.left_at IS NULL
        )
      )
  LOOP
    SELECT m.user_id
    INTO v_heir
    FROM public.chat_conversation_members m
    WHERE m.conversation_id = v_group_id
      AND m.user_id <> OLD.id
      AND m.left_at IS NULL
    ORDER BY (m.role = 'owner') DESC, m.joined_at, m.user_id
    LIMIT 1;

    CONTINUE WHEN v_heir IS NULL;

    UPDATE public.chat_conversation_members
    SET role = 'owner'
    WHERE conversation_id = v_group_id
      AND user_id = v_heir
      AND role <> 'owner';

    UPDATE public.chat_conversations
    SET created_by = v_heir
    WHERE id = v_group_id
      AND created_by = OLD.id;
  END LOOP;

  UPDATE public.chat_conversation_members
  SET added_by = NULL
  WHERE added_by = OLD.id;

  UPDATE public.chat_conversations c
  SET
    pinned_message_id = NULL,
    pinned_preview = NULL,
    pinned_by = NULL,
    pinned_at = NULL
  FROM public.chat_messages msg
  WHERE msg.id = c.pinned_message_id
    AND msg.sender_id = OLD.id;

  UPDATE public.chat_conversations c
  SET
    last_message_at = latest.created_at,
    last_message_preview = latest.preview
  FROM public.chat_conversation_members m
  LEFT JOIN LATERAL (
    SELECT msg.created_at, left(btrim(msg.content), 160) AS preview
    FROM public.chat_messages msg
    WHERE msg.conversation_id = m.conversation_id
      AND msg.sender_id <> OLD.id
      AND msg.deleted_at IS NULL
    ORDER BY msg.created_at DESC
    LIMIT 1
  ) latest ON TRUE
  WHERE m.user_id = OLD.id
    AND c.id = m.conversation_id
    AND c.last_message_at IS DISTINCT FROM latest.created_at;

  PERFORM set_config('codit.chat_rpc', v_previous_chat_rpc, true);
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.release_profile_references() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_release_references ON public.profiles;
CREATE TRIGGER trg_profiles_release_references
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.release_profile_references();

-- Anexos sem mensagem (conta ou conversa apagada, envio interrompido). A Edge Function
-- `storage-cleanup` apaga os arquivos: o Storage não deixa apagar por SQL.
CREATE OR REPLACE FUNCTION public.list_orphan_chat_attachments(
  p_min_age_hours INTEGER DEFAULT 24,
  p_limit INTEGER DEFAULT 500
)
RETURNS TABLE (name TEXT, size_bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT o.name, COALESCE((o.metadata->>'size')::BIGINT, 0)
  FROM storage.objects o
  WHERE o.bucket_id = 'chat-attachments'
    AND o.created_at < NOW() - make_interval(hours => GREATEST(p_min_age_hours, 24))
    AND NOT EXISTS (
      SELECT 1
      FROM public.chat_messages m
      WHERE m.conversation_id::TEXT = split_part(o.name, '/', 1)
        AND strpos(m.metadata_json::TEXT, o.name) > 0
    )
  ORDER BY o.created_at
  LIMIT LEAST(GREATEST(p_limit, 1), 1000);
$$;

REVOKE ALL ON FUNCTION public.list_orphan_chat_attachments(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphan_chat_attachments(INTEGER, INTEGER) TO service_role;

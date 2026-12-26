-- ==============================================================================
-- Codit — Regras das mensagens que só o servidor pode decidir.
--
-- 1. Data e estado: o app podia mandar `created_at` no futuro (a conversa ficava
--    presa no topo e "não lida" para sempre) ou a mensagem já apagada.
-- 2. Aviso com o app fechado: só mensagens de texto chegavam. Foto, áudio, arquivo,
--    código e projeto passam a avisar também.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.set_chat_message_server_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_at := NOW();
    NEW.updated_at := NEW.created_at;
    NEW.deleted_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_chat_message_server_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_chat_messages_server_fields ON public.chat_messages;
CREATE TRIGGER trg_chat_messages_server_fields
  BEFORE INSERT ON public.chat_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.set_chat_message_server_fields();

CREATE OR REPLACE FUNCTION public.notify_push_edge_on_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_has_devices BOOLEAN := FALSE;
  v_url TEXT;
  v_secret TEXT;
BEGIN
  IF TG_TABLE_NAME = 'notifications' THEN
    IF NEW.read_at IS NOT NULL THEN
      RETURN NEW;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.push_devices pd
      WHERE pd.user_id = NEW.recipient_id
    )
    INTO v_has_devices;
  ELSIF TG_TABLE_NAME = 'chat_messages' THEN
    IF NEW.message_type = 'system' OR NEW.deleted_at IS NOT NULL THEN
      RETURN NEW;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM public.chat_conversation_members m
      JOIN public.push_devices pd ON pd.user_id = m.user_id
      WHERE m.conversation_id = NEW.conversation_id
        AND m.left_at IS NULL
        AND m.user_id <> NEW.sender_id
    )
    INTO v_has_devices;
  END IF;

  IF NOT v_has_devices THEN
    RETURN NEW;
  END IF;

  IF to_regnamespace('net') IS NOT NULL AND to_regnamespace('vault') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1 LIMIT 1'
        INTO v_url
        USING 'codit_push_webhook_url';
      EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = $1 LIMIT 1'
        INTO v_secret
        USING 'codit_push_webhook_secret';

      v_url := NULLIF(btrim(COALESCE(v_url, '')), '');
      v_secret := NULLIF(btrim(COALESCE(v_secret, '')), '');

      IF v_url IS NOT NULL AND v_secret IS NOT NULL THEN
        PERFORM net.http_post(
          url := v_url,
          body := jsonb_build_object(
            'type', TG_OP,
            'schema', TG_TABLE_SCHEMA,
            'table', TG_TABLE_NAME,
            'record', to_jsonb(NEW)
          ),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-codit-webhook-secret', v_secret
          ),
          timeout_milliseconds := 5000
        );
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Falha no despacho HTTP assíncrono não deve bloquear gravações no banco.
      NULL;
    END;
  END IF;

  RETURN NEW;
END;
$$;

-- ==============================================================================
-- Codit — Codit Connect: celular como câmera e microfone do computador.
--
-- O computador (principal) cria um pareamento para a chamada em que está; o celular
-- (auxiliar), na MESMA conta, usa o QR ou o código curto e pede para conectar; o
-- computador aprova. A mídia vai direto entre os dois por WebRTC e nunca passa aqui.
--
-- Só RPC: a tabela não tem acesso direto, os segredos ficam em hash, valem uma vez e
-- somem ao serem usados.
--
-- Aditivo. Para desfazer: DROP das 2 policies `codit_realtime_companion_*`, das 6
-- funções e das 2 tabelas deste arquivo. Nada fora dele depende delas.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.companion_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  token_hash BYTEA,
  code_hash BYTEA,
  primary_key_hash BYTEA NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'waiting',
  device_label VARCHAR(40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  CONSTRAINT fk_companion_sessions_owner_id
    FOREIGN KEY (owner_id) REFERENCES public.profiles (id) ON DELETE CASCADE,
  CONSTRAINT fk_companion_sessions_conversation_id
    FOREIGN KEY (conversation_id) REFERENCES public.chat_conversations (id) ON DELETE CASCADE,
  CONSTRAINT chk_companion_sessions_status
    CHECK (status IN ('waiting', 'requested', 'approved', 'ended'))
);

CREATE INDEX IF NOT EXISTS idx_companion_sessions_owner_created
  ON public.companion_sessions (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_companion_sessions_conversation
  ON public.companion_sessions (conversation_id);

CREATE TABLE IF NOT EXISTS public.companion_claim_failures (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_companion_claim_failures_user_id
    FOREIGN KEY (user_id) REFERENCES public.profiles (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_companion_claim_failures_user_created
  ON public.companion_claim_failures (user_id, created_at DESC);

ALTER TABLE public.companion_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companion_claim_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.companion_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.companion_claim_failures FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- Computador: cria o pareamento. Um por conta: o anterior termina aqui.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_companion_session(p_conversation_id UUID)
RETURNS TABLE (id UUID, token TEXT, code TEXT, primary_key TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_alphabet CONSTANT TEXT := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes BYTEA := extensions.gen_random_bytes(8);
  v_token TEXT := encode(extensions.gen_random_bytes(32), 'hex');
  v_primary_key TEXT := encode(extensions.gen_random_bytes(32), 'hex');
  v_code TEXT := '';
  v_id UUID;
  v_expires_at TIMESTAMPTZ := NOW() + INTERVAL '3 minutes';
BEGIN
  IF v_user IS NULL OR NOT public.is_active_chat_member(p_conversation_id, v_user) THEN
    RAISE EXCEPTION 'companion_not_allowed' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('companion:' || v_user::TEXT, 0));

  IF (
    SELECT COUNT(*) FROM public.companion_sessions s
    WHERE s.owner_id = v_user AND s.created_at > NOW() - INTERVAL '10 minutes'
  ) >= 10 THEN
    RAISE EXCEPTION 'companion_rate_limited' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.companion_sessions s
  WHERE s.owner_id = v_user AND s.created_at < NOW() - INTERVAL '1 day';
  DELETE FROM public.companion_claim_failures f
  WHERE f.user_id = v_user AND f.created_at < NOW() - INTERVAL '1 day';

  UPDATE public.companion_sessions s
  SET status = 'ended', ended_at = NOW(), token_hash = NULL, code_hash = NULL
  WHERE s.owner_id = v_user AND s.status <> 'ended';

  FOR i IN 0..7 LOOP
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  END LOOP;

  INSERT INTO public.companion_sessions
    (owner_id, conversation_id, token_hash, code_hash, primary_key_hash, expires_at)
  VALUES (
    v_user,
    p_conversation_id,
    extensions.digest(v_token, 'sha256'),
    extensions.digest(v_code, 'sha256'),
    extensions.digest(v_primary_key, 'sha256'),
    v_expires_at
  )
  RETURNING companion_sessions.id INTO v_id;

  RETURN QUERY SELECT v_id, v_token, v_code, v_primary_key, v_expires_at;
END;
$$;

-- ------------------------------------------------------------------------------
-- Celular: usa o QR ou o código. Devolve o resultado em vez de lançar erro, senão
-- a transação desfaria o registro da tentativa errada.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_companion_session(p_secret TEXT, p_device_label TEXT)
RETURNS TABLE (result TEXT, id UUID, call_title TEXT, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user UUID := auth.uid();
  v_hash BYTEA;
  v_session public.companion_sessions;
  v_title TEXT;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'companion_not_allowed' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('companion:' || v_user::TEXT, 0));

  IF (
    SELECT COUNT(*) FROM public.companion_claim_failures f
    WHERE f.user_id = v_user AND f.created_at > NOW() - INTERVAL '10 minutes'
  ) >= 5 THEN
    RETURN QUERY SELECT 'blocked'::TEXT, NULL::UUID, NULL::TEXT, NULL::TIMESTAMPTZ;
    RETURN;
  END IF;

  v_hash := extensions.digest(left(COALESCE(p_secret, ''), 128), 'sha256');

  -- Só o dono: código certo em outra conta responde igual a código inexistente.
  UPDATE public.companion_sessions s
  SET status = 'requested',
      token_hash = NULL,
      code_hash = NULL,
      device_label = NULLIF(left(btrim(COALESCE(p_device_label, '')), 40), ''),
      expires_at = NOW() + INTERVAL '2 minutes'
  WHERE s.owner_id = v_user
    AND s.status = 'waiting'
    AND s.expires_at > NOW()
    AND (s.token_hash = v_hash OR s.code_hash = v_hash)
    AND public.is_active_chat_member(s.conversation_id, v_user)
  RETURNING s.* INTO v_session;

  IF v_session.id IS NULL THEN
    INSERT INTO public.companion_claim_failures (user_id) VALUES (v_user);
    RETURN QUERY SELECT 'invalid'::TEXT, NULL::UUID, NULL::TEXT, NULL::TIMESTAMPTZ;
    RETURN;
  END IF;

  SELECT COALESCE(
    NULLIF(btrim(c.title), ''),
    (
      SELECT p.full_name
      FROM public.chat_conversation_members m
      JOIN public.profiles p ON p.id = m.user_id
      WHERE m.conversation_id = c.id AND m.user_id <> v_user AND m.left_at IS NULL
      ORDER BY p.full_name
      LIMIT 1
    )
  )
  INTO v_title
  FROM public.chat_conversations c
  WHERE c.id = v_session.conversation_id;

  RETURN QUERY SELECT 'ok'::TEXT, v_session.id, v_title, v_session.expires_at;
END;
$$;

-- ------------------------------------------------------------------------------
-- Os dois lados conferem o estado aqui: o aviso pelo canal é só um cutucão.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_companion_session(p_session_id UUID)
RETURNS TABLE (status TEXT, device_label TEXT, expires_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    CASE WHEN s.expires_at <= NOW() THEN 'ended' ELSE s.status::TEXT END,
    s.device_label::TEXT,
    s.expires_at
  FROM public.companion_sessions s
  WHERE s.id = p_session_id AND s.owner_id = auth.uid();
$$;

-- ------------------------------------------------------------------------------
-- Computador: aprova. Exige a chave que só ele recebeu, para o celular não poder
-- aprovar a si mesmo.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_companion_session(p_session_id UUID, p_primary_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.companion_sessions s
  SET status = 'approved', expires_at = NOW() + INTERVAL '4 hours'
  WHERE s.id = p_session_id
    AND s.owner_id = auth.uid()
    AND s.status = 'requested'
    AND s.expires_at > NOW()
    AND s.primary_key_hash = extensions.digest(left(COALESCE(p_primary_key, ''), 128), 'sha256')
    AND public.is_active_chat_member(s.conversation_id, s.owner_id);
  RETURN FOUND;
END;
$$;

-- Qualquer um dos dois aparelhos encerra; repetir não dá erro.
CREATE OR REPLACE FUNCTION public.end_companion_session(p_session_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.companion_sessions s
  SET status = 'ended', ended_at = NOW(), token_hash = NULL, code_hash = NULL
  WHERE s.id = p_session_id AND s.owner_id = auth.uid() AND s.status <> 'ended';
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_use_companion_topic(p_session_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.companion_sessions s
    WHERE s.id = p_session_id
      AND s.owner_id = auth.uid()
      AND s.status <> 'ended'
      AND s.expires_at > NOW()
      AND public.is_active_chat_member(s.conversation_id, s.owner_id)
  );
$$;

REVOKE ALL ON FUNCTION public.create_companion_session(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.claim_companion_session(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_companion_session(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_companion_session(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.end_companion_session(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_use_companion_topic(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_companion_session(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_companion_session(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_companion_session(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_companion_session(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_companion_session(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_use_companion_topic(UUID) TO authenticated;

-- ------------------------------------------------------------------------------
-- Canal privado `codit:companion:<sessão>`: só broadcast, só o dono.
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS codit_realtime_companion_select ON realtime.messages;
    CREATE POLICY codit_realtime_companion_select
      ON realtime.messages
      FOR SELECT
      TO authenticated
      USING (
        extension = 'broadcast'
        AND split_part(realtime.topic(), ':', 1) = 'codit'
        AND split_part(realtime.topic(), ':', 2) = 'companion'
        AND split_part(realtime.topic(), ':', 4) = ''
        AND public.can_use_companion_topic(public.try_parse_uuid(split_part(realtime.topic(), ':', 3)))
      );

    DROP POLICY IF EXISTS codit_realtime_companion_insert ON realtime.messages;
    CREATE POLICY codit_realtime_companion_insert
      ON realtime.messages
      FOR INSERT
      TO authenticated
      WITH CHECK (
        extension = 'broadcast'
        AND split_part(realtime.topic(), ':', 1) = 'codit'
        AND split_part(realtime.topic(), ':', 2) = 'companion'
        AND split_part(realtime.topic(), ':', 4) = ''
        AND public.can_use_companion_topic(public.try_parse_uuid(split_part(realtime.topic(), ':', 3)))
      );
  END IF;
END;
$$;

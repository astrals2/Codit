/**
 * Supabase Edge Function: send-push
 * Despacha notificações push FCM HTTP v1 com prioridade alta (heads-up Android)
 * a partir de webhooks internos do banco (`notifications`, `chat_messages`) ou
 * de chamada autenticada para ligações de voz (`voice_call`).
 *
 * Segredos configurados exclusivamente via Supabase Secrets (`Deno.env.get`):
 *   - SUPABASE_URL (automático no Supabase)
 *   - SUPABASE_SERVICE_ROLE_KEY (automático no Supabase)
 *   - FIREBASE_PROJECT_ID
 *   - FIREBASE_CLIENT_EMAIL
 *   - FIREBASE_PRIVATE_KEY
 *   - FIREBASE_TOKEN_URI (opcional, padrão https://oauth2.googleapis.com/token)
 *   - PUSH_WEBHOOK_SECRET
 */

import {
  buildCallNoticeSpec,
  CALL_RINGING_TIMEOUT_MS,
  CALL_RINGING_TIMEOUT_SECONDS,
  type CallNotice,
  CallRingingRegistry,
  isWithinQuietHours,
  type PushNotificationCategory,
  UUID_REGEX,
  validateQuickReplyInput,
} from "./helpers.ts";
import {
  getRequiredEnv,
  timingSafeEqualStrings,
} from "./firebase-auth.ts";
import {
  fetchSupabaseRest,
  callSupabaseRpc,
  broadcastRealtimeEvents,
  persistCallSessionRinging,
  findCallSessionOwner,
  findRingingCallIdForConversation,
  readCallSessionState,
  updateCallSessionStatusInDb,
} from "./supabase-rest.ts";
import { buildSharedCorsHeaders } from "../_shared/cors.ts";
import { dispatchPushToDevices, type PushDeviceRecord } from "./delivery.ts";

const VOICE_CALL_RATE_LIMIT_MS = 10_000;
const MAX_REQUEST_BODY_BYTES = 64 * 1024;

declare const EdgeRuntime:
  { waitUntil?: (promise: Promise<unknown>) => void } | undefined;

function buildCorsHeaders(req?: Request): Record<string, string> {
  return buildSharedCorsHeaders(req, ["x-codit-webhook-secret"]);
}

type NotificationCategory = Exclude<
  PushNotificationCategory,
  "voice_call_cancel"
>;

type PrefCategoryKey =
  | "messages"
  | "voice_calls"
  | "project_likes"
  | "project_comments"
  | "friend_requests"
  | "friend_accepted"
  | "group_invites"
  | "classrooms"
  | "achievements"
  | "duels"
  | "streaks";

const voiceCallRateLimits = new Map<string, number>();
const callRingingRegistry = new CallRingingRegistry(CALL_RINGING_TIMEOUT_MS);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function filterUnblockedRecipients(
  supabaseUrl: string,
  serviceKey: string,
  actorId: string,
  recipientIds: string[],
): Promise<string[]> {
  if (recipientIds.length === 0) {
    return [];
  }
  try {
    const blocks = await fetchSupabaseRest<
      Array<{ blocker_id: string; blocked_id: string }>
    >(
      supabaseUrl,
      serviceKey,
      `user_blocks?or=(blocker_id.eq.${encodeURIComponent(actorId)},blocked_id.eq.${encodeURIComponent(actorId)})&select=blocker_id,blocked_id`,
    );
    if (blocks.length === 0) {
      return recipientIds;
    }
    const blockedSet = new Set<string>();
    for (const row of blocks) {
      if (row.blocker_id === actorId) blockedSet.add(row.blocked_id);
      if (row.blocked_id === actorId) blockedSet.add(row.blocker_id);
    }
    return recipientIds.filter((id) => !blockedSet.has(id));
  } catch (error) {
    // Sem saber quem bloqueou quem, não notifica ninguém (falha fechada).
    console.warn("[send-push] block lookup failed", error);
    return [];
  }
}

async function authenticateBearerUser(
  req: Request,
  supabaseUrl: string,
  serviceKey: string,
): Promise<{ userId: string; jwt: string } | { error: Response }> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = match?.[1]?.trim() ?? "";
  if (!jwt) {
    return { error: jsonResponse({ error: "Autenticação obrigatória." }, 401) };
  }

  const userRes = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/auth/v1/user`,
    {
      method: "GET",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${jwt}`,
      },
    },
  );
  if (!userRes.ok) {
    return {
      error: jsonResponse({ error: "Sessão inválida." }, 401),
    };
  }
  const userJson = (await userRes.json()) as { id?: string };
  const userId = typeof userJson.id === "string" ? userJson.id : "";
  if (!UUID_REGEX.test(userId)) {
    return {
      error: jsonResponse({ error: "Usuário não identificado." }, 401),
    };
  }
  return { userId, jwt };
}

function extractConversationIdFromLink(
  linkHref: string | null | undefined,
): string | null {
  if (!linkHref) {
    return null;
  }
  const match = linkHref.match(/[?&]c=([^&]+)/);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function mapCategoryToPrefKey(category: NotificationCategory): PrefCategoryKey {
  switch (category) {
    case "message":
      return "messages";
    case "voice_call":
      return "voice_calls";
    case "project_like":
      return "project_likes";
    case "project_comment":
      return "project_comments";
    case "friend_request":
      return "friend_requests";
    case "friend_accepted":
      return "friend_accepted";
    case "group_invite":
      return "group_invites";
    case "classroom":
      return "classrooms";
    case "achievement":
    case "applause":
      return "achievements";
    case "duel":
      return "duels";
    case "streak":
      return "streaks";
  }
}

function shouldSendPushForPrefs(
  rawPrefs: unknown,
  prefKey: PrefCategoryKey,
  conversationId: string | null,
): boolean {
  if (!rawPrefs || typeof rawPrefs !== "object") {
    return true;
  }

  const record = rawPrefs as Record<string, unknown>;
  const muteAll = record.mute_all ?? record.muteAll;
  if (muteAll === true) {
    return false;
  }

  const pushEnabled = record.browser_push_enabled ?? record.browserPushEnabled;
  if (pushEnabled === false) {
    return false;
  }

  // Chamadas de voz tocam mesmo no horário de silêncio.
  if (prefKey !== "voice_calls" && isWithinQuietHours(record)) {
    return false;
  }

  const categories = record.categories;
  if (categories && typeof categories === "object") {
    const catValue = (categories as Record<string, unknown>)[prefKey];
    if (catValue === false) {
      return false;
    }
  }

  if (
    conversationId &&
    (prefKey === "messages" ||
      prefKey === "voice_calls" ||
      prefKey === "group_invites")
  ) {
    const mutedIds =
      record.muted_conversation_ids ?? record.mutedConversationIds;
    if (Array.isArray(mutedIds) && mutedIds.includes(conversationId)) {
      return false;
    }
  }

  return true;
}

function sanitizeSafeLinkHref(rawHref: unknown): string {
  if (
    typeof rawHref === "string" &&
    rawHref.startsWith("/") &&
    !rawHref.startsWith("//") &&
    // `/\host` vira `//host` no navegador.
    !rawHref.includes("\\")
  ) {
    return rawHref.slice(0, 200);
  }
  return "/";
}

function formatActorDisplayName(
  profile: { full_name?: string | null; username?: string | null } | undefined,
  fallback: string,
): string {
  const fullName = profile?.full_name?.trim();
  if (fullName) {
    return fullName;
  }
  const username = profile?.username?.trim();
  if (username) {
    return `@${username}`;
  }
  return fallback;
}

async function handleNotificationsWebhook(
  supabaseUrl: string,
  serviceKey: string,
  eventType: string,
  record: Record<string, unknown>,
): Promise<Response> {
  if (eventType !== "INSERT" && eventType !== "UPDATE") {
    return jsonResponse({ skipped: "unsupported_event_type" });
  }

  if (record.read_at !== null && record.read_at !== undefined) {
    return jsonResponse({ skipped: "already_read" });
  }

  const recipientId =
    typeof record.recipient_id === "string" ? record.recipient_id : "";
  const category =
    typeof record.category === "string"
      ? (record.category as NotificationCategory)
      : null;
  const title = typeof record.title === "string" ? record.title.trim() : "";
  const id = typeof record.id === "string" ? record.id : "";

  if (!UUID_REGEX.test(recipientId) || !category || !title || !id) {
    return jsonResponse({ skipped: "invalid_notification_record" });
  }

  const linkHref = sanitizeSafeLinkHref(record.link_href);
  const conversationId = extractConversationIdFromLink(linkHref);
  const prefKey = mapCategoryToPrefKey(category);
  const actorId =
    typeof record.actor_id === "string" && UUID_REGEX.test(record.actor_id)
      ? record.actor_id
      : null;

  if (actorId) {
    const allowed = await filterUnblockedRecipients(
      supabaseUrl,
      serviceKey,
      actorId,
      [recipientId],
    );
    if (allowed.length === 0) {
      return jsonResponse({ skipped: "blocked_recipient" });
    }
  }

  const [profiles, devices, actorProfiles] = await Promise.all([
    fetchSupabaseRest<Array<{ notification_prefs?: unknown }>>(
      supabaseUrl,
      serviceKey,
      `profiles?id=eq.${encodeURIComponent(recipientId)}&select=notification_prefs&limit=1`,
    ),
    fetchSupabaseRest<PushDeviceRecord[]>(
      supabaseUrl,
      serviceKey,
      `push_devices?user_id=eq.${encodeURIComponent(recipientId)}&platform=in.(android,web)&select=user_id,platform,token,p256dh,auth_secret`,
    ),
    actorId
      ? fetchSupabaseRest<
          Array<{
            id: string;
            full_name: string | null;
            username: string | null;
            avatar_url: string | null;
          }>
        >(
          supabaseUrl,
          serviceKey,
          `public_profiles?id=eq.${encodeURIComponent(actorId)}&select=id,full_name,username,avatar_url&limit=1`,
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  if (devices.length === 0) {
    return jsonResponse({ skipped: "no_registered_devices" });
  }

  if (
    !shouldSendPushForPrefs(
      profiles[0]?.notification_prefs,
      prefKey,
      conversationId,
    )
  ) {
    return jsonResponse({ skipped: "muted_by_preferences" });
  }

  const rawBody = typeof record.body === "string" ? record.body.trim() : "";
  const entityKey =
    typeof record.entity_key === "string" && record.entity_key.trim()
      ? record.entity_key.trim()
      : `notif:${id}`;
  const actor = actorProfiles[0];

  const result = await dispatchPushToDevices(
    supabaseUrl,
    serviceKey,
    devices,
    {
      title: title.slice(0, 140),
      body: (rawBody || "Você tem uma nova atualização no Codit.").slice(
        0,
        240,
      ),
      linkHref,
      category,
      conversationId,
      conversationTitle: title.slice(0, 140),
      isGroup: false,
      tag: entityKey,
      ttl: "86400s",
      actorId,
      actorName: actor
        ? formatActorDisplayName(actor, title.slice(0, 140))
        : title.slice(0, 140),
      actorUsername: actor?.username ?? null,
      actorAvatarUrl: actor?.avatar_url ?? null,
    },
    undefined,
    profiles[0]?.notification_prefs,
  );

  return jsonResponse({ ok: true, table: "notifications", ...result });
}

/** Mesmos prefixos que o banco grava na prévia da lista de conversas. */
const MESSAGE_PUSH_PREFIX: Record<string, string> = {
  text: "",
  code: "[Código] ",
  image: "[Imagem] ",
  file: "[Arquivo] ",
  audio: "[Áudio] ",
  project_share: "[Projeto] ",
};

async function handleChatMessageWebhook(
  supabaseUrl: string,
  serviceKey: string,
  eventType: string,
  record: Record<string, unknown>,
): Promise<Response> {
  if (eventType !== "INSERT") {
    return jsonResponse({ skipped: "unsupported_event_type" });
  }

  const prefix = MESSAGE_PUSH_PREFIX[String(record.message_type)];
  if (prefix === undefined || record.deleted_at) {
    return jsonResponse({ skipped: "system_or_deleted" });
  }

  const conversationId =
    typeof record.conversation_id === "string" ? record.conversation_id : "";
  const senderId = typeof record.sender_id === "string" ? record.sender_id : "";
  const content =
    typeof record.content === "string" ? record.content.trim() : "";

  if (
    !UUID_REGEX.test(conversationId) ||
    !UUID_REGEX.test(senderId) ||
    !content
  ) {
    return jsonResponse({ skipped: "invalid_chat_message_record" });
  }

  const [conversations, senderProfiles, members] = await Promise.all([
    fetchSupabaseRest<
      Array<{ id: string; kind: string; title: string | null }>
    >(
      supabaseUrl,
      serviceKey,
      `chat_conversations?id=eq.${encodeURIComponent(conversationId)}&select=id,kind,title&limit=1`,
    ),
    fetchSupabaseRest<
      Array<{
        full_name: string | null;
        username: string | null;
        avatar_url: string | null;
      }>
    >(
      supabaseUrl,
      serviceKey,
      `public_profiles?id=eq.${encodeURIComponent(senderId)}&select=full_name,username,avatar_url&limit=1`,
    ),
    fetchSupabaseRest<Array<{ user_id: string }>>(
      supabaseUrl,
      serviceKey,
      `chat_conversation_members?conversation_id=eq.${encodeURIComponent(conversationId)}&left_at=is.null&user_id=neq.${encodeURIComponent(senderId)}&select=user_id`,
    ),
  ]);

  const conversation = conversations[0];
  if (!conversation || members.length === 0) {
    return jsonResponse({ skipped: "no_recipients" });
  }

  const rawRecipientIds = members
    .map((m) => m.user_id)
    .filter((id) => UUID_REGEX.test(id));
  const recipientIds = await filterUnblockedRecipients(
    supabaseUrl,
    serviceKey,
    senderId,
    rawRecipientIds,
  );
  if (recipientIds.length === 0) {
    return jsonResponse({ skipped: "no_valid_recipients" });
  }

  const idFilter = `in.(${recipientIds.join(",")})`;
  const [recipientProfiles, devices] = await Promise.all([
    fetchSupabaseRest<Array<{ id: string; notification_prefs?: unknown }>>(
      supabaseUrl,
      serviceKey,
      `profiles?id=${encodeURIComponent(idFilter)}&select=id,notification_prefs`,
    ),
    fetchSupabaseRest<PushDeviceRecord[]>(
      supabaseUrl,
      serviceKey,
      `push_devices?user_id=${encodeURIComponent(idFilter)}&platform=in.(android,web)&select=user_id,platform,token,p256dh,auth_secret`,
    ),
  ]);

  if (devices.length === 0) {
    return jsonResponse({ skipped: "no_registered_devices" });
  }

  const prefsByUser = new Map<string, unknown>();
  for (const profile of recipientProfiles) {
    prefsByUser.set(profile.id, profile.notification_prefs);
  }

  const eligibleDevices = devices.filter((device) =>
    device.user_id
      ? shouldSendPushForPrefs(
          prefsByUser.get(device.user_id),
          "messages",
          conversationId,
        )
      : false,
  );

  if (eligibleDevices.length === 0) {
    return jsonResponse({ skipped: "all_recipients_muted" });
  }

  const senderProfile = senderProfiles[0];
  const senderName = formatActorDisplayName(senderProfile, "Nova mensagem");
  const isGroup = conversation.kind === "group";
  const groupTitle = conversation.title?.trim() || "Grupo Codit";
  const title = isGroup ? `${senderName} em ${groupTitle}` : senderName;

  const result = await dispatchPushToDevices(
    supabaseUrl,
    serviceKey,
    eligibleDevices,
    {
      title: title.slice(0, 140),
      body: `${prefix}${content}`.slice(0, 180),
      linkHref: `/mensagens?c=${encodeURIComponent(conversationId)}`,
      category: "message",
      conversationId,
      conversationTitle: (isGroup ? groupTitle : senderName).slice(0, 140),
      isGroup,
      tag: `conv:${conversationId}`,
      ttl: "86400s",
      actorId: senderId,
      actorName: senderName.slice(0, 120),
      actorUsername: senderProfile?.username ?? null,
      actorAvatarUrl: senderProfile?.avatar_url ?? null,
      supportsReply: true,
    },
    prefsByUser,
  );

  return jsonResponse({ ok: true, table: "chat_messages", ...result });
}

function isVoiceCallRateLimited(
  callerId: string,
  conversationId: string,
): boolean {
  const now = Date.now();
  const key = `${callerId}:${conversationId}`;
  const prev = voiceCallRateLimits.get(key);
  if (prev !== undefined && now - prev < VOICE_CALL_RATE_LIMIT_MS) {
    return true;
  }
  voiceCallRateLimits.set(key, now);
  if (voiceCallRateLimits.size > 500) {
    for (const [entryKey, ts] of voiceCallRateLimits.entries()) {
      if (now - ts > VOICE_CALL_RATE_LIMIT_MS * 3) {
        voiceCallRateLimits.delete(entryKey);
      }
    }
  }
  return false;
}

/** Aparelhos que o toque alcança: quem silenciou chamadas fica de fora. */
async function loadCallDevices(
  supabaseUrl: string,
  serviceKey: string,
  userIds: string[],
  conversationId: string,
): Promise<{
  registeredCount: number;
  devices: PushDeviceRecord[];
  prefsByUser: Map<string, unknown>;
}> {
  if (userIds.length === 0) {
    return { registeredCount: 0, devices: [], prefsByUser: new Map() };
  }
  const idFilter = `in.(${userIds.join(",")})`;
  const [profiles, registered] = await Promise.all([
    fetchSupabaseRest<Array<{ id: string; notification_prefs?: unknown }>>(
      supabaseUrl,
      serviceKey,
      `profiles?id=${encodeURIComponent(idFilter)}&select=id,notification_prefs`,
    ),
    fetchSupabaseRest<PushDeviceRecord[]>(
      supabaseUrl,
      serviceKey,
      `push_devices?user_id=${encodeURIComponent(idFilter)}&platform=in.(android,web)&select=user_id,platform,token,p256dh,auth_secret`,
    ),
  ]);
  const prefsByUser = new Map(
    profiles.map((profile) => [profile.id, profile.notification_prefs]),
  );
  return {
    registeredCount: registered.length,
    devices: registered.filter(
      (device) =>
        device.user_id &&
        shouldSendPushForPrefs(
          prefsByUser.get(device.user_id),
          "voice_calls",
          conversationId,
        ),
    ),
    prefsByUser,
  };
}

async function handleVoiceCallPush(
  req: Request,
  supabaseUrl: string,
  serviceKey: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const auth = await authenticateBearerUser(req, supabaseUrl, serviceKey);
  if ("error" in auth) {
    return auth.error;
  }
  const callerId = auth.userId;

  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  if (!UUID_REGEX.test(conversationId)) {
    return jsonResponse({ error: "Identificador de conversa inválido." }, 400);
  }

  const rawCallId = typeof body.callId === "string" ? body.callId.trim() : "";
  let callId = UUID_REGEX.test(rawCallId) ? rawCallId : crypto.randomUUID();
  const hasVideo = body.hasVideo === true;

  if (isVoiceCallRateLimited(callerId, conversationId)) {
    return jsonResponse({ skipped: "rate_limited", callId });
  }

  const [conversations, activeMembers, callerProfiles] = await Promise.all([
    fetchSupabaseRest<
      Array<{ id: string; kind: string; title: string | null }>
    >(
      supabaseUrl,
      serviceKey,
      `chat_conversations?id=eq.${encodeURIComponent(conversationId)}&select=id,kind,title&limit=1`,
    ),
    fetchSupabaseRest<Array<{ user_id: string }>>(
      supabaseUrl,
      serviceKey,
      `chat_conversation_members?conversation_id=eq.${encodeURIComponent(conversationId)}&left_at=is.null&select=user_id`,
    ),
    fetchSupabaseRest<
      Array<{
        full_name: string | null;
        username: string | null;
        avatar_url: string | null;
      }>
    >(
      supabaseUrl,
      serviceKey,
      `public_profiles?id=eq.${encodeURIComponent(callerId)}&select=full_name,username,avatar_url&limit=1`,
    ),
  ]);

  const conversation = conversations[0];
  if (!conversation) {
    return jsonResponse({ error: "Conversa não encontrada." }, 404);
  }

  const isCallerActiveMember = activeMembers.some(
    (m) => m.user_id === callerId,
  );
  if (!isCallerActiveMember) {
    return jsonResponse({ error: "Você não participa desta conversa." }, 403);
  }

  // O Map em memória só vale dentro de uma instância; o limite real fica no
  // banco. Sem resposta do banco, não toca (falha fechada).
  try {
    const slotGranted = await callSupabaseRpc<boolean>(
      supabaseUrl,
      serviceKey,
      "consume_voice_call_push_slot",
      { p_user_id: callerId, p_conversation_id: conversationId },
    );
    if (slotGranted !== true) {
      return jsonResponse({ skipped: "rate_limited", callId });
    }
  } catch (error) {
    console.warn("[send-push] consume_voice_call_push_slot failed", error);
    return jsonResponse({ skipped: "rate_limited", callId });
  }

  // `callId` vem do cliente: se já pertence a outra conversa ou a outra pessoa,
  // esta chamada recebe um id novo em vez de reaproveitar o alheio.
  const existingCall = await findCallSessionOwner(supabaseUrl, serviceKey, callId);
  if (
    existingCall &&
    (existingCall.conversation_id !== conversationId ||
      existingCall.caller_id !== callerId)
  ) {
    callId = crypto.randomUUID();
  }

  const rawRecipientIds = activeMembers
    .map((m) => m.user_id)
    .filter((id) => id !== callerId && UUID_REGEX.test(id));
  const recipientIds = await filterUnblockedRecipients(
    supabaseUrl,
    serviceKey,
    callerId,
    rawRecipientIds,
  );

  if (recipientIds.length === 0) {
    return jsonResponse({ skipped: "no_recipients", callId });
  }

  if (conversation.kind === "direct") {
    const peerId = recipientIds[0];
    if (!peerId) {
      return jsonResponse({ skipped: "no_peer", callId });
    }
    const areFriends = await callSupabaseRpc<boolean>(
      supabaseUrl,
      serviceKey,
      "are_users_friends",
      { p_user_a: callerId, p_user_b: peerId },
    );
    if (!areFriends) {
      return jsonResponse(
        { error: "Apenas amigos aceitos podem chamar em DMs." },
        403,
      );
    }
  }

  const {
    registeredCount,
    devices: eligibleDevices,
    prefsByUser,
  } = await loadCallDevices(
    supabaseUrl,
    serviceKey,
    recipientIds,
    conversationId,
  );

  const callerProfile = callerProfiles[0];
  const callerName = formatActorDisplayName(callerProfile, "Amigo do Codit");
  const isGroup = conversation.kind === "group";
  const groupTitle = conversation.title?.trim() || "Grupo Codit";
  const title = isGroup
    ? `Ligação no grupo ${groupTitle}`
    : hasVideo
      ? `${callerName} está chamando com vídeo`
      : `${callerName} está chamando por voz`;

  await persistCallSessionRinging(supabaseUrl, serviceKey, {
    callId,
    conversationId,
    callerId,
    hasVideo,
  });

  const { waitPromise } = callRingingRegistry.registerRinging(
    {
      callId,
      conversationId,
      callerId,
      recipientIds,
      hasVideo,
      timeoutMs: CALL_RINGING_TIMEOUT_MS,
    },
    async (expiredSession) => {
      const { status, answeredBy } = await readCallSessionState(
        supabaseUrl,
        serviceKey,
        expiredSession.callId,
        expiredSession.conversationId,
      );
      const sendMissedNotice = () =>
        dispatchPushToDevices(
          supabaseUrl,
          serviceKey,
          eligibleDevices.filter((device) => device.user_id !== answeredBy),
          buildCallNoticeSpec("missed", {
            callId: expiredSession.callId,
            conversationId: expiredSession.conversationId,
            groupTitle: isGroup ? groupTitle : null,
            callerId,
            callerName,
            callerUsername: callerProfile?.username ?? null,
            callerAvatarUrl: callerProfile?.avatar_url ?? null,
          }),
          prefsByUser,
        );
      // A chamada do grupo segue: só quem não entrou fica com a perdida.
      if (isGroup && status === "active") {
        await sendMissedNotice();
        return;
      }
      if (status !== "ringing") {
        return;
      }

      const timedOutAt = new Date().toISOString();
      await updateCallSessionStatusInDb(
        supabaseUrl,
        serviceKey,
        expiredSession.callId,
        expiredSession.conversationId,
        {
          status: "missed",
          ended_at: timedOutAt,
          end_reason: "timeout",
        },
        true,
      );

      const timeoutPayload = {
        callId: expiredSession.callId,
        conversationId: expiredSession.conversationId,
        callerId: expiredSession.callerId,
        reason: "missed",
        timedOutAt,
      };

      const broadcastTargets = [
        {
          topic: `codit:user-inbox:${expiredSession.callerId}`,
          event: "call:timeout",
          payload: timeoutPayload,
        },
        ...expiredSession.recipientIds.map((rid) => ({
          topic: `codit:user-inbox:${rid}`,
          event: "call:timeout",
          payload: timeoutPayload,
        })),
      ];

      await Promise.allSettled([
        broadcastRealtimeEvents(supabaseUrl, serviceKey, broadcastTargets),
        sendMissedNotice(),
      ]);
    },
  );

  if (
    typeof EdgeRuntime !== "undefined" &&
    typeof EdgeRuntime?.waitUntil === "function"
  ) {
    EdgeRuntime.waitUntil(waitPromise);
  }

  if (eligibleDevices.length === 0) {
    return jsonResponse({
      ok: true,
      skipped:
        registeredCount === 0
          ? "no_registered_devices"
          : "all_recipients_muted",
      callId,
      timeoutSeconds: CALL_RINGING_TIMEOUT_SECONDS,
    });
  }

  const result = await dispatchPushToDevices(
    supabaseUrl,
    serviceKey,
    eligibleDevices,
    {
      title: title.slice(0, 140),
      body: "Toque para entrar na chamada no Codit.",
      linkHref: `/mensagens?c=${encodeURIComponent(conversationId)}`,
      category: "voice_call",
      conversationId,
      conversationTitle: (isGroup ? groupTitle : callerName).slice(0, 140),
      isGroup,
      tag: `call:${conversationId}`,
      ttl: `${CALL_RINGING_TIMEOUT_SECONDS}s`,
      actorId: callerId,
      actorName: callerName.slice(0, 120),
      actorUsername: callerProfile?.username ?? null,
      actorAvatarUrl: callerProfile?.avatar_url ?? null,
      callId,
      hasVideo,
      timeoutSeconds: CALL_RINGING_TIMEOUT_SECONDS,
      supportsReply: false,
    },
    prefsByUser,
  );

  return jsonResponse({
    ok: true,
    kind: "voice_call",
    callId,
    timeoutSeconds: CALL_RINGING_TIMEOUT_SECONDS,
    ...result,
  });
}

async function handleVoiceCallStateChange(
  req: Request,
  supabaseUrl: string,
  serviceKey: string,
  body: Record<string, unknown>,
  action: "answer" | "decline" | "cancel",
): Promise<Response> {
  const auth = await authenticateBearerUser(req, supabaseUrl, serviceKey);
  if ("error" in auth) {
    return auth.error;
  }
  const actorId = auth.userId;

  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  if (!UUID_REGEX.test(conversationId)) {
    return jsonResponse({ error: "Identificador de conversa inválido." }, 400);
  }

  const rawCallId = typeof body.callId === "string" ? body.callId.trim() : "";
  const requestedCallId = UUID_REGEX.test(rawCallId) ? rawCallId : null;

  const [conversations, activeMembers] = await Promise.all([
    fetchSupabaseRest<Array<{ kind: string; title: string | null }>>(
      supabaseUrl,
      serviceKey,
      `chat_conversations?id=eq.${encodeURIComponent(conversationId)}&select=kind,title&limit=1`,
    ),
    fetchSupabaseRest<Array<{ user_id: string }>>(
      supabaseUrl,
      serviceKey,
      `chat_conversation_members?conversation_id=eq.${encodeURIComponent(conversationId)}&left_at=is.null&select=user_id`,
    ),
  ]);
  if (!activeMembers.some((m) => m.user_id === actorId)) {
    return jsonResponse({ error: "Você não participa desta conversa." }, 403);
  }
  const isGroup = conversations[0]?.kind === "group";

  // O registro de toques fica em memória de uma instância; outra instância pode
  // atender o "answer". Sem callId, busca no banco a chamada que ainda toca.
  const session = callRingingRegistry.getSession(
    conversationId,
    requestedCallId,
  );
  const callId =
    requestedCallId ??
    session?.callId ??
    (await findRingingCallIdForConversation(
      supabaseUrl,
      serviceKey,
      conversationId,
    ));
  const stored = callId
    ? await findCallSessionOwner(supabaseUrl, serviceKey, callId).catch(
        () => null,
      )
    : null;
  const callerId =
    session?.callerId ??
    (stored?.conversation_id === conversationId ? stored.caller_id : null);
  if (action === "cancel" && callerId && callerId !== actorId) {
    return jsonResponse({ error: "Só quem ligou encerra o toque." }, 403);
  }

  // Num grupo, atender ou recusar só vale para quem tocou no botão: os outros
  // seguem ouvindo o toque e podem entrar.
  const endsForEveryone = action === "cancel" || !isGroup;
  const wasDeclined = action === "decline" || body.declined === true;
  const nowIso = new Date().toISOString();
  if (endsForEveryone) {
    if (action === "answer") {
      callRingingRegistry.markAnswered(conversationId, callId);
    } else {
      callRingingRegistry.markCancelled(conversationId, callId);
    }
  }
  const wasRinging =
    callId && (action === "answer" || endsForEveryone)
      ? await updateCallSessionStatusInDb(
          supabaseUrl,
          serviceKey,
          callId,
          conversationId,
          action === "answer"
            ? { status: "active", answered_by: actorId, answered_at: nowIso }
            : {
                status: "cancelled",
                ended_at: nowIso,
                end_reason: wasDeclined ? "declined" : "cancelled",
              },
          true,
        )
      : false;

  // Numa conversa direta, quem chega depois do fim não tem mais a quem avisar.
  const isDirectAndOver =
    !isGroup && !wasRinging && (action === "decline" || stored !== null);
  if (isDirectAndOver) {
    return jsonResponse({ ok: true, skipped: "not_ringing", callId });
  }

  let notice: CallNotice = "ended";
  if (action === "answer") {
    notice = "answered";
  } else if (action === "decline") {
    notice = "declined";
  } else if (wasRinging && !wasDeclined) {
    notice = "missed";
  }

  const audienceIds =
    action === "cancel"
      ? await filterUnblockedRecipients(
          supabaseUrl,
          serviceKey,
          actorId,
          activeMembers
            .map((m) => m.user_id)
            .filter((id) => id !== actorId && UUID_REGEX.test(id)),
        )
      : [actorId];
  const [{ devices, prefsByUser }, actorProfiles] = await Promise.all([
    loadCallDevices(
      supabaseUrl,
      serviceKey,
      audienceIds,
      conversationId,
    ).catch(() => ({ devices: [], prefsByUser: new Map<string, unknown>() })),
    notice === "missed"
      ? fetchSupabaseRest<
          Array<{
            full_name: string | null;
            username: string | null;
            avatar_url: string | null;
          }>
        >(
          supabaseUrl,
          serviceKey,
          `public_profiles?id=eq.${encodeURIComponent(actorId)}&select=full_name,username,avatar_url&limit=1`,
        ).catch(() => [])
      : Promise.resolve([]),
  ]);

  const statePayload = {
    callId: callId ?? undefined,
    conversationId,
    callerId: callerId ?? actorId,
    reason: action === "answer" ? "timeout" : "cancelled",
    timedOutAt: nowIso,
    ...(action === "answer" ? { answeredBy: actorId } : {}),
  };
  const events: Array<{
    topic: string;
    event: string;
    payload: Record<string, unknown>;
  }> = audienceIds.map((id) => ({
    topic: `codit:user-inbox:${id}`,
    event: action === "answer" ? "call:answered" : "call:cancelled",
    payload: statePayload,
  }));
  if (action === "decline" && callId) {
    // Quem recusa com o app fechado não está na sala para avisar quem ligou.
    events.push({
      topic: `codit:call:${conversationId}`,
      event: "call:declined",
      payload: { userId: actorId, callId },
    });
  }

  await Promise.allSettled([
    broadcastRealtimeEvents(supabaseUrl, serviceKey, events),
    dispatchPushToDevices(
      supabaseUrl,
      serviceKey,
      devices,
      buildCallNoticeSpec(notice, {
        callId,
        conversationId,
        groupTitle: isGroup
          ? conversations[0]?.title?.trim() || "Grupo Codit"
          : null,
        callerId,
        callerName: formatActorDisplayName(actorProfiles[0], "Amigo do Codit"),
        callerUsername: actorProfiles[0]?.username ?? null,
        callerAvatarUrl: actorProfiles[0]?.avatar_url ?? null,
      }),
      prefsByUser,
    ),
  ]);

  return jsonResponse({ ok: true, kind: `voice_call_${action}`, callId });
}

async function handleQuickReply(
  req: Request,
  supabaseUrl: string,
  serviceKey: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const auth = await authenticateBearerUser(req, supabaseUrl, serviceKey);
  if ("error" in auth) {
    return auth.error;
  }
  const senderId = auth.userId;

  const validated = validateQuickReplyInput(body);
  if (!validated.ok) {
    return jsonResponse({ error: validated.error }, 400);
  }
  const { conversationId, content } = validated;

  const [conversations, activeMembers] = await Promise.all([
    fetchSupabaseRest<
      Array<{ id: string; kind: string; title: string | null }>
    >(
      supabaseUrl,
      serviceKey,
      `chat_conversations?id=eq.${encodeURIComponent(conversationId)}&select=id,kind,title&limit=1`,
    ),
    fetchSupabaseRest<Array<{ user_id: string }>>(
      supabaseUrl,
      serviceKey,
      `chat_conversation_members?conversation_id=eq.${encodeURIComponent(conversationId)}&left_at=is.null&select=user_id`,
    ),
  ]);

  const conversation = conversations[0];
  if (!conversation) {
    return jsonResponse({ error: "Conversa não encontrada." }, 404);
  }

  if (!activeMembers.some((m) => m.user_id === senderId)) {
    return jsonResponse({ error: "Você não participa desta conversa." }, 403);
  }

  const recipientIds = activeMembers
    .map((m) => m.user_id)
    .filter((id) => id !== senderId && UUID_REGEX.test(id));

  if (conversation.kind === "direct") {
    const peerId = recipientIds[0];
    if (!peerId) {
      return jsonResponse({ error: "Destinatário indisponível." }, 400);
    }
    const areFriends = await callSupabaseRpc<boolean>(
      supabaseUrl,
      serviceKey,
      "are_users_friends",
      { p_user_a: senderId, p_user_b: peerId },
    );
    if (!areFriends) {
      return jsonResponse(
        { error: "Apenas amigos aceitos podem enviar mensagens diretas." },
        403,
      );
    }
  }

  // Grava com o JWT de quem responde (não com a service role): RLS,
  // bloqueios, silenciamento da moderação e demais gatilhos valem como no app.
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() ?? "";
  if (!anonKey) {
    console.error("[send-push] SUPABASE_ANON_KEY ausente para resposta rápida");
    return jsonResponse(
      { error: "Não foi possível enviar a resposta agora." },
      500,
    );
  }
  const insertRes = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/rest/v1/chat_messages`,
    {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${auth.jwt}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        conversation_id: conversationId,
        sender_id: senderId,
        message_type: "text",
        content,
      }),
    },
  );

  if (!insertRes.ok) {
    const detail = await insertRes.text().catch(() => "");
    console.error(
      `[send-push] quick reply insert failed (${insertRes.status}): ${detail.slice(0, 160)}`,
    );
    const denied = insertRes.status >= 400 && insertRes.status < 500;
    return jsonResponse(
      {
        error: denied
          ? "Você não pode enviar mensagens nesta conversa agora."
          : "Não foi possível enviar a resposta agora.",
      },
      denied ? 403 : 500,
    );
  }

  const insertedRows = (await insertRes.json()) as Array<{
    id?: string;
    created_at?: string;
  }>;
  const created = insertedRows[0];

  // O trigger `on_chat_message_inserted` já atualiza `last_read_at` do remetente
  // e publica `message:notify` via `realtime.send` privado para os destinatários.
  return jsonResponse({
    ok: true,
    kind: "reply",
    conversationId,
    messageId: created?.id ?? null,
  });
}

// CORS por requisição: um global compartilhado entre requisições simultâneas
// podia devolver a origem de outra chamada.
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  const response = await handleRequest(req);
  for (const [name, value] of Object.entries(buildCorsHeaders(req))) {
    response.headers.set(name, value);
  }
  return response;
});

async function handleRequest(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = getRequiredEnv("SUPABASE_URL");
    const serviceKey = getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY");

    // Webhooks e chamadas de voz trazem poucos KB; recusa corpos grandes antes
    // de interpretar o JSON.
    const declaredLength = Number(req.headers.get("content-length") ?? "0");
    if (declaredLength > MAX_REQUEST_BODY_BYTES) {
      return jsonResponse({ error: "Payload muito grande." }, 413);
    }
    const rawBody = await req.text().catch(() => "");
    if (rawBody.length > MAX_REQUEST_BODY_BYTES) {
      return jsonResponse({ error: "Payload muito grande." }, 413);
    }
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(rawBody) as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object") {
      return jsonResponse({ error: "Payload JSON inválido." }, 400);
    }

    const webhookSecretHeader =
      req.headers.get("x-codit-webhook-secret")?.trim() ?? "";
    if (webhookSecretHeader) {
      const configuredSecret =
        Deno.env.get("PUSH_WEBHOOK_SECRET")?.trim() ?? "";
      if (
        configuredSecret.length < 16 ||
        !(await timingSafeEqualStrings(webhookSecretHeader, configuredSecret))
      ) {
        return jsonResponse({ error: "Assinatura de webhook inválida." }, 401);
      }

      const table = typeof body.table === "string" ? body.table : "";
      const eventType = typeof body.type === "string" ? body.type : "";
      const record =
        body.record && typeof body.record === "object"
          ? (body.record as Record<string, unknown>)
          : null;

      if (!record) {
        return jsonResponse({ skipped: "missing_record" });
      }

      if (table === "notifications") {
        return await handleNotificationsWebhook(
          supabaseUrl,
          serviceKey,
          eventType,
          record,
        );
      }

      if (table === "chat_messages") {
        return await handleChatMessageWebhook(
          supabaseUrl,
          serviceKey,
          eventType,
          record,
        );
      }

      return jsonResponse({ skipped: "unhandled_table" });
    }

    if (body.kind === "voice_call") {
      return await handleVoiceCallPush(req, supabaseUrl, serviceKey, body);
    }

    if (body.kind === "voice_call_answer") {
      return await handleVoiceCallStateChange(
        req,
        supabaseUrl,
        serviceKey,
        body,
        "answer",
      );
    }

    if (body.kind === "voice_call_decline") {
      return await handleVoiceCallStateChange(
        req,
        supabaseUrl,
        serviceKey,
        body,
        "decline",
      );
    }

    if (body.kind === "voice_call_cancel") {
      return await handleVoiceCallStateChange(
        req,
        supabaseUrl,
        serviceKey,
        body,
        "cancel",
      );
    }

    if (body.kind === "reply" || body.kind === "notification_reply") {
      return await handleQuickReply(req, supabaseUrl, serviceKey, body);
    }

    return jsonResponse({ error: "Requisição não autorizada." }, 401);
  } catch (error) {
    console.error(
      "[send-push] unhandled error:",
      error instanceof Error ? error.message : String(error),
    );
    return jsonResponse(
      { error: "Erro interno ao processar notificação." },
      500,
    );
  }
}

export const CALL_RINGING_TIMEOUT_SECONDS = 60;
export const CALL_RINGING_TIMEOUT_MS = CALL_RINGING_TIMEOUT_SECONDS * 1000;
export const MAX_QUICK_REPLY_LENGTH = 2000;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PushNotificationCategory =
  | "message"
  | "voice_call"
  | "voice_call_cancel"
  | "project_like"
  | "project_comment"
  | "friend_request"
  | "friend_accepted"
  | "group_invite"
  | "classroom"
  | "achievement"
  | "duel"
  | "streak"
  | "applause";

export interface PushMessageSpec {
  title: string;
  body: string;
  linkHref: string;
  category: PushNotificationCategory;
  conversationId: string | null;
  conversationTitle?: string | null;
  isGroup?: boolean;
  tag: string;
  ttl: string;
  actorId?: string | null;
  actorName?: string | null;
  actorUsername?: string | null;
  actorAvatarUrl?: string | null;
  callId?: string | null;
  hasVideo?: boolean;
  timeoutSeconds?: number | null;
  supportsReply?: boolean;
  callNotice?: CallNotice;
  /** Só troca o toque na tela; sem ele, o aparelho não mostra nada. */
  onlyIfRinging?: boolean;
}

/** Como o toque terminou para quem recebe o aviso. */
export type CallNotice = "missed" | "answered" | "declined" | "ended";

/** Aviso que toma o lugar do toque nos aparelhos. */
export function buildCallNoticeSpec(
  notice: CallNotice,
  call: {
    callId: string | null;
    conversationId: string;
    groupTitle: string | null;
    callerId: string | null;
    callerName: string;
    callerUsername: string | null;
    callerAvatarUrl: string | null;
  },
): PushMessageSpec {
  const isMissed = notice === "missed";
  const [title, body] = {
    missed: [
      "Chamada perdida",
      call.groupTitle
        ? `${call.callerName} ligou no grupo ${call.groupTitle}.`
        : `${call.callerName} ligou para você.`,
    ],
    answered: ["Chamada atendida", "Você atendeu em outro aparelho."],
    declined: ["Chamada recusada", "Você recusou em outro aparelho."],
    ended: ["Chamada encerrada", "A ligação já terminou."],
  }[notice] as [string, string];

  return {
    title,
    body,
    linkHref: `/mensagens?c=${encodeURIComponent(call.conversationId)}`,
    category: "voice_call_cancel",
    conversationId: call.conversationId,
    conversationTitle: (call.groupTitle ?? call.callerName).slice(0, 140),
    isGroup: Boolean(call.groupTitle),
    tag: `call:${call.conversationId}`,
    // A perdida espera o aparelho voltar; o resto só vale durante o toque.
    ttl: isMissed ? "86400s" : `${CALL_RINGING_TIMEOUT_SECONDS}s`,
    actorId: call.callerId,
    actorName: call.callerName.slice(0, 120),
    actorUsername: call.callerUsername,
    actorAvatarUrl: call.callerAvatarUrl,
    callId: call.callId,
    callNotice: notice,
    // No grupo não dá para saber quem entrou: quem está na chamada não vê "perdida".
    onlyIfRinging: !isMissed || Boolean(call.groupTitle),
  };
}

export interface FcmDataOnlyMessagePayload {
  message: {
    token: string;
    data: Record<string, string>;
    android: {
      priority: "HIGH";
      ttl: string;
      collapse_key: string;
    };
  };
}

export function sanitizeAvatarUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") {
    return "";
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return "";
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * Monta payload FCM HTTP v1 data-only para que `CoditFirebaseMessagingService.onMessageReceived`
 * seja sempre invocado no Android (inclusive em segundo plano/Doze), permitindo renderizar
 * `largeIcon` circular com avatar e ação `RemoteInput` ("Responder").
 */
/** O aviso de quem escondeu a prévia: sem texto, remetente nem foto. */
export function redactPushPreview(spec: PushMessageSpec): PushMessageSpec {
  const anonymous: PushMessageSpec = {
    ...spec,
    conversationTitle: "Codit",
    actorId: null,
    actorName: "Codit",
    actorUsername: null,
    actorAvatarUrl: null,
  };
  const isMissedCall = spec.callNotice === "missed";
  if (spec.category === "voice_call_cancel" && !isMissedCall) {
    // "Chamada atendida", recusada ou encerrada não dizem de quem era.
    return anonymous;
  }
  const bodies: Partial<Record<PushNotificationCategory, string>> = {
    message: "Você recebeu uma nova mensagem.",
    voice_call: "Chamada recebida. Abra o Codit para responder.",
    voice_call_cancel: "Você tem uma chamada perdida.",
  };
  return {
    ...anonymous,
    title: "Codit",
    body: bodies[spec.category] ?? "Você tem uma nova notificação no Codit.",
  };
}

export function buildFcmDataOnlyMessage(
  deviceToken: string,
  rawSpec: PushMessageSpec,
  options?: { hidePreview?: boolean },
): FcmDataOnlyMessagePayload {
  const hidePreview = options?.hidePreview === true;
  const spec = hidePreview ? redactPushPreview(rawSpec) : rawSpec;
  const safeAvatarUrl = sanitizeAvatarUrl(spec.actorAvatarUrl);
  const safeConversationTitle = (spec.conversationTitle ?? spec.title).trim();
  const safeActorName = (spec.actorName ?? spec.title).trim();
  const supportsReply =
    spec.supportsReply ??
    (spec.category === "message" && Boolean(spec.conversationId));

  return {
    message: {
      token: deviceToken,
      data: {
        title: spec.title,
        body: spec.body,
        linkHref: spec.linkHref,
        category: spec.category,
        conversationId: spec.conversationId ?? "",
        conversationTitle: safeConversationTitle,
        isGroup: spec.isGroup ? "true" : "false",
        tag: spec.tag,
        actorId: spec.actorId ?? "",
        actorName: safeActorName,
        actorUsername: spec.actorUsername ?? "",
        actorAvatarUrl: safeAvatarUrl,
        avatarUrl: safeAvatarUrl,
        largeIcon: safeAvatarUrl,
        callId: spec.callId ?? "",
        hasVideo: spec.hasVideo ? "true" : "false",
        timeoutSeconds:
          typeof spec.timeoutSeconds === "number" && spec.timeoutSeconds > 0
            ? String(spec.timeoutSeconds)
            : "",
        supportsReply: supportsReply ? "true" : "false",
        callNotice: spec.callNotice ?? "",
        onlyIfRinging: spec.onlyIfRinging ? "true" : "false",
        hidePreview: hidePreview ? "true" : "false",
      },
      android: {
        priority: "HIGH",
        ttl: spec.ttl,
        collapse_key: spec.tag.slice(0, 64),
      },
    },
  };
}

export type QuickReplyValidationResult =
  | { ok: true; conversationId: string; content: string }
  | { ok: false; error: string };

export function validateQuickReplyInput(
  body: Record<string, unknown>,
): QuickReplyValidationResult {
  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  if (!UUID_REGEX.test(conversationId)) {
    return { ok: false, error: "Identificador de conversa inválido." };
  }

  const rawContent =
    typeof body.content === "string"
      ? body.content
      : typeof body.replyText === "string"
        ? body.replyText
        : typeof body.reply === "string"
          ? body.reply
          : "";

  const content = rawContent.trim();
  if (!content) {
    return { ok: false, error: "Escreva uma resposta antes de enviar." };
  }
  if (content.length > MAX_QUICK_REPLY_LENGTH) {
    return {
      ok: false,
      error: `A resposta pode ter no máximo ${MAX_QUICK_REPLY_LENGTH} caracteres.`,
    };
  }

  return { ok: true, conversationId, content };
}

export type CallSessionStatus =
  "ringing" | "active" | "missed" | "cancelled" | "ended";

export interface RingingCallSession {
  callId: string;
  conversationId: string;
  callerId: string;
  recipientIds: string[];
  hasVideo: boolean;
  status: CallSessionStatus;
  startedAtMs: number;
  expiresAtMs: number;
}

interface InternalRingingEntry {
  session: RingingCallSession;
  timerId: ReturnType<typeof setTimeout> | null;
  resolveWait: (() => void) | null;
}

/**
 * Gerenciador determinístico de estado `ringing` com timeout automático de 60s.
 * Ao expirar sem atendimento, transita para `missed` e aciona `onTimeout` uma única vez.
 */
export class CallRingingRegistry {
  private readonly entriesByCallId = new Map<string, InternalRingingEntry>();
  private readonly activeCallIdByConversation = new Map<string, string>();
  private readonly defaultTimeoutMs: number;

  constructor(defaultTimeoutMs = CALL_RINGING_TIMEOUT_MS) {
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  registerRinging(
    input: {
      callId: string;
      conversationId: string;
      callerId: string;
      recipientIds: string[];
      hasVideo?: boolean;
      timeoutMs?: number;
    },
    onTimeout: (session: RingingCallSession) => Promise<void> | void,
  ): { session: RingingCallSession; waitPromise: Promise<void> } {
    const existingCallId = this.activeCallIdByConversation.get(
      input.conversationId,
    );
    if (existingCallId && existingCallId !== input.callId) {
      this.cancelTimerOnly(existingCallId);
    }

    const now = Date.now();
    const timeoutMs = input.timeoutMs ?? this.defaultTimeoutMs;
    const session: RingingCallSession = {
      callId: input.callId,
      conversationId: input.conversationId,
      callerId: input.callerId,
      recipientIds: [...input.recipientIds],
      hasVideo: Boolean(input.hasVideo),
      status: "ringing",
      startedAtMs: now,
      expiresAtMs: now + timeoutMs,
    };

    let resolveWait: (() => void) | null = null;
    const waitPromise = new Promise<void>((resolve) => {
      resolveWait = resolve;
    });

    const entry: InternalRingingEntry = {
      session,
      timerId: null,
      resolveWait,
    };

    entry.timerId = setTimeout(() => {
      entry.timerId = null;
      if (entry.session.status !== "ringing") {
        entry.resolveWait?.();
        entry.resolveWait = null;
        return;
      }

      entry.session.status = "missed";
      if (
        this.activeCallIdByConversation.get(entry.session.conversationId) ===
        entry.session.callId
      ) {
        this.activeCallIdByConversation.delete(entry.session.conversationId);
      }

      Promise.resolve(onTimeout({ ...entry.session }))
        .catch(() => undefined)
        .finally(() => {
          entry.resolveWait?.();
          entry.resolveWait = null;
        });
    }, timeoutMs);

    this.entriesByCallId.set(input.callId, entry);
    this.activeCallIdByConversation.set(input.conversationId, input.callId);

    return { session: { ...session }, waitPromise };
  }

  markAnswered(
    conversationId: string,
    callId?: string | null,
  ): RingingCallSession | null {
    const entry = this.findEntry(conversationId, callId);
    if (!entry) {
      return null;
    }
    if (entry.session.status === "ringing") {
      entry.session.status = "active";
    }
    this.clearEntryTimer(entry);
    return { ...entry.session };
  }

  markCancelled(
    conversationId: string,
    callId?: string | null,
  ): RingingCallSession | null {
    const entry = this.findEntry(conversationId, callId);
    if (!entry) {
      return null;
    }
    if (entry.session.status === "ringing") {
      entry.session.status = "cancelled";
    }
    this.clearEntryTimer(entry);
    if (
      this.activeCallIdByConversation.get(entry.session.conversationId) ===
      entry.session.callId
    ) {
      this.activeCallIdByConversation.delete(entry.session.conversationId);
    }
    return { ...entry.session };
  }

  getSession(
    conversationId: string,
    callId?: string | null,
  ): RingingCallSession | null {
    const entry = this.findEntry(conversationId, callId);
    return entry ? { ...entry.session } : null;
  }

  clearAll(): void {
    for (const entry of this.entriesByCallId.values()) {
      this.clearEntryTimer(entry);
    }
    this.entriesByCallId.clear();
    this.activeCallIdByConversation.clear();
  }

  private findEntry(
    conversationId: string,
    callId?: string | null,
  ): InternalRingingEntry | null {
    if (callId) {
      const entry = this.entriesByCallId.get(callId);
      return entry?.session.conversationId === conversationId ? entry : null;
    }
    const activeId = this.activeCallIdByConversation.get(conversationId);
    if (!activeId) {
      return null;
    }
    return this.entriesByCallId.get(activeId) ?? null;
  }

  private cancelTimerOnly(callId: string): void {
    const entry = this.entriesByCallId.get(callId);
    if (entry) {
      this.clearEntryTimer(entry);
    }
  }

  private clearEntryTimer(entry: InternalRingingEntry): void {
    if (entry.timerId !== null) {
      clearTimeout(entry.timerId);
      entry.timerId = null;
    }
    if (entry.resolveWait) {
      entry.resolveWait();
      entry.resolveWait = null;
    }
  }
}

export interface WebPushPayload {
  title: string;
  body: string;
  linkHref: string;
  category: PushNotificationCategory;
  tag: string;
  conversationId: string;
  callId: string;
  hasVideo: boolean;
  icon: string;
  badge: string;
  requireInteraction: boolean;
  silent: boolean;
  onlyIfRinging: boolean;
}

export function shouldHidePushPreview(rawPrefs: unknown): boolean {
  if (!rawPrefs || typeof rawPrefs !== "object") {
    return false;
  }
  const record = rawPrefs as Record<string, unknown>;
  return (record.hide_push_preview ?? record.hidePushPreview) === true;
}

function sanitizeSafeLinkPath(rawHref: unknown): string {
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

/**
 * Monta payload Web Push enxuto e sem conteúdo sensível.
 * Quando `hidePreview` está ativo (equivalente a `VISIBILITY_PRIVATE`),
 * oculta remetente/texto da mensagem e exibe apenas aviso genérico.
 */
export function buildWebPushPayload(
  spec: PushMessageSpec,
  options?: { hidePreview?: boolean },
): WebPushPayload {
  const { title, body } =
    options?.hidePreview === true ? redactPushPreview(spec) : spec;
  const isSilentCancel =
    spec.category === "voice_call_cancel" && !spec.body.trim();

  return {
    title: title.trim().slice(0, 140) || "Codit",
    body: body.trim().slice(0, 240),
    linkHref: sanitizeSafeLinkPath(spec.linkHref),
    category: spec.category,
    tag: spec.tag.slice(0, 64),
    conversationId: spec.conversationId ?? "",
    callId: spec.callId ?? "",
    hasVideo: Boolean(spec.hasVideo),
    icon: "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
    requireInteraction: spec.category === "voice_call",
    silent: isSilentCancel,
    onlyIfRinging: spec.onlyIfRinging === true,
  };
}

export interface RealtimeBroadcastEventInput {
  topic: string;
  event: string;
  payload: Record<string, unknown>;
}

export function buildRealtimeBroadcastBody(
  messages: ReadonlyArray<RealtimeBroadcastEventInput>,
): {
  messages: Array<RealtimeBroadcastEventInput & { private: true }>;
} {
  return {
    messages: messages.map((message) => ({
      topic: message.topic,
      event: message.event,
      payload: message.payload,
      private: true,
    })),
  };
}

const QUIET_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minutesOfDay(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = QUIET_TIME_RE.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function localMinutesOfDay(now: Date, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    return Number.isFinite(hour) && Number.isFinite(minute)
      ? hour * 60 + minute
      : null;
  } catch {
    return null;
  }
}

/**
 * Horário de silêncio do destinatário (`quiet_hours_*` em `notification_prefs`).
 * Janela que cruza a meia-noite (ex.: 22:00-07:00) é suportada. Dados inválidos
 * nunca silenciam (falha aberta).
 */
export function isWithinQuietHours(
  rawPrefs: unknown,
  now: Date = new Date(),
): boolean {
  if (!rawPrefs || typeof rawPrefs !== "object") {
    return false;
  }
  const record = rawPrefs as Record<string, unknown>;
  if ((record.quiet_hours_enabled ?? record.quietHoursEnabled) !== true) {
    return false;
  }
  const start = minutesOfDay(
    record.quiet_hours_start ?? record.quietHoursStart,
  );
  const end = minutesOfDay(record.quiet_hours_end ?? record.quietHoursEnd);
  const zone = record.quiet_hours_timezone ?? record.quietHoursTimezone;
  if (
    start === null ||
    end === null ||
    start === end ||
    typeof zone !== "string"
  ) {
    return false;
  }
  const current = localMinutesOfDay(now, zone);
  if (current === null) {
    return false;
  }
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

import { z } from "zod";
import { uuidSchema } from "@/modules/social/social-schemas";

export const MAX_GROUP_MEMBERS = 10;
export const MAX_GROUP_INVITEES = MAX_GROUP_MEMBERS - 1;
export const MIN_GROUP_INVITEES = 1;
export const MAX_GROUP_TITLE_LENGTH = 80;
export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_CODE_MESSAGE_LENGTH = 8000;
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_AUDIO_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_AUDIO_DURATION_SECONDS = 120;
export const MAX_CHAT_AUDIO_DURATION_MS =
  MAX_CHAT_AUDIO_DURATION_SECONDS * 1000;
export const MAX_AUDIO_WAVEFORM_BARS = 32;
export const ALLOWED_CHAT_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;
export const ALLOWED_CHAT_AUDIO_MIME_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "audio/mpeg",
  "audio/wav",
] as const;
export type AllowedChatAudioMimeType =
  (typeof ALLOWED_CHAT_AUDIO_MIME_TYPES)[number];
export const ALLOWED_CHAT_AUDIO_EXTENSIONS = [
  "webm",
  "m4a",
  "mp4",
  "ogg",
  "mp3",
  "wav",
] as const;
export type AllowedChatAudioExtension =
  (typeof ALLOWED_CHAT_AUDIO_EXTENSIONS)[number];
export const ALLOWED_CHAT_FILE_EXTENSIONS = [
  "txt",
  "md",
  "pdf",
  "zip",
  "json",
  "csv",
] as const;
export type AllowedChatFileExtension =
  (typeof ALLOWED_CHAT_FILE_EXTENSIONS)[number];
export const ALLOWED_CHAT_FILE_MIME_TYPES = [
  "text/plain",
  "text/markdown",
  "application/pdf",
  "application/zip",
  "application/x-zip-compressed",
  "application/json",
  "text/csv",
] as const;
export const CHAT_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "🔥",
  "😂",
  "🚀",
  "👀",
] as const;
export const CALL_RINGING_TIMEOUT_SECONDS = 60;
export const CALL_RINGING_TIMEOUT_MS = CALL_RINGING_TIMEOUT_SECONDS * 1000;

export const DEFAULT_WEBRTC_ICE_SERVERS: ReadonlyArray<RTCIceServer> = [
  {
    urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"],
  },
  {
    urls: "stun:stun.cloudflare.com:3478",
  },
];

export const sendChatMessageSchema = z.object({
  content: z
    .string({ error: "Escreva uma mensagem antes de enviar." })
    .trim()
    .min(1, "Escreva uma mensagem antes de enviar.")
    .max(
      MAX_MESSAGE_LENGTH,
      `A mensagem pode ter no máximo ${MAX_MESSAGE_LENGTH} caracteres.`,
    ),
  replyToMessageId: uuidSchema.nullable().optional(),
});

export const editChatMessageSchema = z.object({
  content: z
    .string({ error: "Escreva o novo texto da mensagem." })
    .trim()
    .min(1, "A mensagem não pode ficar vazia.")
    .max(
      MAX_MESSAGE_LENGTH,
      `A mensagem pode ter no máximo ${MAX_MESSAGE_LENGTH} caracteres.`,
    ),
});

export function canEditChatMessage(
  message: {
    sender_id: string;
    message_type: string;
    created_at: string;
    deleted_at: string | null;
  },
  userId: string,
  nowMs: number = Date.now(),
): boolean {
  if (
    message.sender_id !== userId ||
    message.message_type !== "text" ||
    message.deleted_at !== null
  ) {
    return false;
  }
  const createdMs = Date.parse(message.created_at);
  if (Number.isNaN(createdMs)) {
    return false;
  }
  return nowMs - createdMs <= MESSAGE_EDIT_WINDOW_MS;
}

export const sendCodeMessageSchema = z.object({
  code: z
    .string({ error: "Informe o código antes de enviar." })
    .trim()
    .min(1, "Informe o código antes de enviar.")
    .max(
      MAX_CODE_MESSAGE_LENGTH,
      `O bloco de código pode ter no máximo ${MAX_CODE_MESSAGE_LENGTH} caracteres.`,
    ),
  language: z.string().trim().min(1).max(32).default("javascript"),
  filename: z
    .string()
    .trim()
    .max(80, "Nome de arquivo muito longo.")
    .optional(),
});

/** `metadata_json` de um pedido de ajuda vindo da lição (mensagem `code`). */
export const lessonHelpMetadataSchema = z
  .object({
    kind: z.literal("lesson_help"),
    lessonSlug: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9-]{0,119}$/, "Lição inválida."),
    lessonTitle: z.string().trim().min(1).max(160),
    // Ausentes quando o pedido sai do chat (`/ajuda`), sem uma rodada de testes.
    passed: z.number().int().min(0).max(500).optional(),
    total: z.number().int().min(0).max(500).optional(),
    language: z.string().trim().min(1).max(32),
  })
  .refine((value) => (value.passed ?? 0) <= (value.total ?? Number.MAX_SAFE_INTEGER), {
    message: "Testes aprovados acima do total.",
  });

export type LessonHelpMetadata = z.infer<typeof lessonHelpMetadataSchema>;

/** Lê o metadata de uma mensagem; `null` quando não é um pedido de ajuda válido. */
export function parseLessonHelpMetadata(raw: unknown): LessonHelpMetadata | null {
  const parsed = lessonHelpMetadataSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Link que abre a lição com o código do pedido (`?ajuda=<messageId>`). */
export function buildLessonHelpHref(lessonSlug: string, messageId?: string | null): string {
  const base = `/trilhas/licao?slug=${encodeURIComponent(lessonSlug)}`;
  return messageId ? `${base}&ajuda=${encodeURIComponent(messageId)}` : base;
}

export const chatReactionEmojiSchema = z.enum(CHAT_REACTION_EMOJIS);

export const searchConversationQuerySchema = z
  .string()
  .trim()
  .min(1, "Digite um termo para buscar.")
  .max(120, "Termo de busca muito longo.");

export function validateChatImageFile(file: {
  type: string;
  size: number;
  name?: string;
}): { ok: true; extension: string } | { ok: false; message: string } {
  const mime = file.type.toLowerCase();
  if (
    !ALLOWED_CHAT_IMAGE_MIME_TYPES.includes(
      mime as (typeof ALLOWED_CHAT_IMAGE_MIME_TYPES)[number],
    )
  ) {
    return {
      ok: false,
      message: "Envie apenas imagens PNG, JPG, WEBP ou GIF.",
    };
  }
  if (file.size <= 0 || file.size > MAX_CHAT_IMAGE_BYTES) {
    return {
      ok: false,
      message: "A imagem deve ter no máximo 5 MB.",
    };
  }

  const extMap: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
  };
  return { ok: true, extension: extMap[mime] ?? "png" };
}

const CHAT_FILE_ALLOWED_MIMES_BY_EXT: Record<
  AllowedChatFileExtension,
  ReadonlyArray<string>
> = {
  txt: ["text/plain"],
  md: ["text/markdown", "text/plain"],
  pdf: ["application/pdf"],
  zip: ["application/zip", "application/x-zip-compressed"],
  json: ["application/json", "text/plain"],
  csv: ["text/csv", "text/plain"],
};

const CHAT_FILE_CANONICAL_MIME_BY_EXT: Record<
  AllowedChatFileExtension,
  string
> = {
  txt: "text/plain",
  md: "text/markdown",
  pdf: "application/pdf",
  zip: "application/zip",
  json: "application/json",
  csv: "text/csv",
};

export function validateChatAttachmentFile(file: {
  name?: string;
  type: string;
  size: number;
}):
  | {
      ok: true;
      extension: AllowedChatFileExtension;
      mimeType: string;
      safeName: string;
    }
  | { ok: false; message: string } {
  const rawName = (file.name ?? "").trim();
  const baseName = rawName.split(/[\\/]/).pop() ?? "";
  const dotIdx = baseName.lastIndexOf(".");
  const rawExt = dotIdx > 0 ? baseName.slice(dotIdx + 1).toLowerCase() : "";

  if (
    !ALLOWED_CHAT_FILE_EXTENSIONS.includes(rawExt as AllowedChatFileExtension)
  ) {
    return {
      ok: false,
      message: "Envie apenas arquivos TXT, MD, PDF, ZIP, JSON ou CSV.",
    };
  }

  const extension = rawExt as AllowedChatFileExtension;
  const mime = (file.type ?? "").trim().toLowerCase();
  const allowedMimes = CHAT_FILE_ALLOWED_MIMES_BY_EXT[extension];

  if (mime && !allowedMimes.includes(mime)) {
    return {
      ok: false,
      message: "Tipo MIME incompatível com a extensão permitida do arquivo.",
    };
  }

  if (file.size <= 0 || file.size > MAX_CHAT_FILE_BYTES) {
    return {
      ok: false,
      message: "O arquivo deve ter entre 1 byte e 5 MB.",
    };
  }

  const safeName =
    baseName.replace(/[^\w.\- ()]/g, "_").slice(0, 120) ||
    `arquivo.${extension}`;
  const canonicalMime =
    mime &&
    ALLOWED_CHAT_FILE_MIME_TYPES.includes(
      mime as (typeof ALLOWED_CHAT_FILE_MIME_TYPES)[number],
    )
      ? mime
      : CHAT_FILE_CANONICAL_MIME_BY_EXT[extension];

  return {
    ok: true,
    extension,
    mimeType: canonicalMime,
    safeName,
  };
}

export function formatChatFileSize(bytes?: number | null): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return "Tamanho desconhecido";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const AUDIO_EXTENSION_BY_MIME: Record<
  AllowedChatAudioMimeType,
  AllowedChatAudioExtension
> = {
  "audio/webm": "webm",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

export function normalizeChatAudioMimeType(
  rawMime?: string | null,
): AllowedChatAudioMimeType | null {
  if (!rawMime) {
    return null;
  }
  const base = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/x-m4a" || base === "audio/aac" || base === "video/mp4") {
    return "audio/mp4";
  }
  if (base === "audio/mp3") {
    return "audio/mpeg";
  }
  if (base === "audio/x-wav" || base === "audio/wave") {
    return "audio/wav";
  }
  if (base === "video/webm") {
    return "audio/webm";
  }
  if (
    ALLOWED_CHAT_AUDIO_MIME_TYPES.includes(base as AllowedChatAudioMimeType)
  ) {
    return base as AllowedChatAudioMimeType;
  }
  return null;
}

export function sanitizeAudioWaveform(
  waveform?: ReadonlyArray<number> | null,
): number[] {
  if (!Array.isArray(waveform) || waveform.length === 0) {
    return [];
  }
  return waveform.slice(0, MAX_AUDIO_WAVEFORM_BARS).map((value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return 12;
    }
    return Math.round(Math.max(6, Math.min(100, value)));
  });
}

export function formatAudioDuration(durationMs?: number | null): string {
  if (
    typeof durationMs !== "number" ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return "0:00";
  }
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function validateChatAudioFile(file: {
  type: string;
  size: number;
  durationMs?: number | null;
}):
  | {
      ok: true;
      extension: AllowedChatAudioExtension;
      mimeType: AllowedChatAudioMimeType;
      durationMs: number;
    }
  | { ok: false; message: string } {
  const mimeType = normalizeChatAudioMimeType(file.type);
  if (!mimeType) {
    return {
      ok: false,
      message:
        "Formato de áudio não suportado. Use WEBM, M4A/MP4, OGG, MP3 ou WAV.",
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      message: "O áudio gravado está vazio.",
    };
  }
  if (file.size > MAX_CHAT_AUDIO_BYTES) {
    return {
      ok: false,
      message: "O áudio deve ter no máximo 5 MB.",
    };
  }

  const durationMs =
    typeof file.durationMs === "number" && Number.isFinite(file.durationMs)
      ? Math.round(file.durationMs)
      : 0;
  if (durationMs < 0) {
    return {
      ok: false,
      message: "Duração do áudio inválida.",
    };
  }
  if (durationMs > MAX_CHAT_AUDIO_DURATION_MS + 1000) {
    return {
      ok: false,
      message: `A mensagem de voz pode ter no máximo ${MAX_CHAT_AUDIO_DURATION_SECONDS / 60} minutos.`,
    };
  }

  return {
    ok: true,
    extension: AUDIO_EXTENSION_BY_MIME[mimeType],
    mimeType,
    durationMs: Math.min(durationMs, MAX_CHAT_AUDIO_DURATION_MS),
  };
}

export const groupTitleSchema = z
  .string({ error: "Informe um nome para o grupo." })
  .trim()
  .min(1, "Informe um nome para o grupo.")
  .max(
    MAX_GROUP_TITLE_LENGTH,
    `O nome do grupo pode ter no máximo ${MAX_GROUP_TITLE_LENGTH} caracteres.`,
  );

export const createGroupConversationSchema = z.object({
  title: groupTitleSchema,
  memberIds: z
    .array(uuidSchema, { error: "Selecione pelo menos 1 amigo para o grupo." })
    .transform((ids) => Array.from(new Set(ids)))
    .refine(
      (ids) => ids.length >= MIN_GROUP_INVITEES,
      "Convide pelo menos 1 amigo para criar um grupo.",
    )
    .refine(
      (ids) => ids.length <= MAX_GROUP_INVITEES,
      `Grupos no Codit permitem no máximo ${MAX_GROUP_MEMBERS} pessoas (você + até ${MAX_GROUP_INVITEES} amigos).`,
    ),
});

export type GroupAdditionValidationResult =
  { ok: true; newMemberIds: string[] } | { ok: false; message: string };

export function validateGroupMemberAddition(
  currentActiveCount: number,
  existingMemberIds: ReadonlyArray<string>,
  candidateFriendIds: ReadonlyArray<string>,
): GroupAdditionValidationResult {
  const uniqueCandidates: string[] = [];
  const seen = new Set<string>();

  for (const rawId of candidateFriendIds) {
    const parsed = uuidSchema.safeParse(rawId);
    if (!parsed.success) {
      return { ok: false, message: "Identificador de amigo inválido." };
    }
    if (!seen.has(parsed.data)) {
      seen.add(parsed.data);
      uniqueCandidates.push(parsed.data);
    }
  }

  const existingSet = new Set(existingMemberIds);
  const newMemberIds = uniqueCandidates.filter((id) => !existingSet.has(id));

  if (newMemberIds.length === 0) {
    return {
      ok: false,
      message: "Selecione pelo menos 1 amigo que ainda não esteja no grupo.",
    };
  }

  if (
    currentActiveCount >= MAX_GROUP_MEMBERS ||
    currentActiveCount + newMemberIds.length > MAX_GROUP_MEMBERS
  ) {
    return {
      ok: false,
      message: `Grupos no Codit permitem no máximo ${MAX_GROUP_MEMBERS} pessoas participantes.`,
    };
  }

  return { ok: true, newMemberIds };
}

const signalBaseSchema = {
  conversationId: uuidSchema,
  fromUserId: uuidSchema,
  toUserId: uuidSchema,
  fromSessionId: z.string().trim().min(1).max(120),
  toSessionId: z.string().trim().min(1).max(120).optional(),
};

const videoTrackMetaSchema = z
  .object({
    cameraStreamId: z.string().trim().min(1).max(160).nullable().optional(),
    screenStreamId: z.string().trim().min(1).max(160).nullable().optional(),
  })
  .optional();

export const callSignalEnvelopeSchema = z.discriminatedUnion("kind", [
  z.object({
    ...signalBaseSchema,
    kind: z.literal("offer"),
    sdp: z.object({
      type: z.literal("offer"),
      sdp: z.string().min(1),
    }),
    videoTrackMeta: videoTrackMetaSchema,
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("answer"),
    sdp: z.object({
      type: z.literal("answer"),
      sdp: z.string().min(1),
    }),
    videoTrackMeta: videoTrackMetaSchema,
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("ice-candidate"),
    candidate: z.object({
      candidate: z.string(),
      sdpMid: z.string().nullable().optional(),
      sdpMLineIndex: z.number().nullable().optional(),
      usernameFragment: z.string().nullable().optional(),
    }),
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("video-track-state"),
    trackKind: z.enum(["camera", "screen"]),
    active: z.boolean(),
    streamId: z.string().trim().min(1).max(160).nullable().optional(),
    trackId: z.string().trim().min(1).max(160).nullable().optional(),
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("camera-stopped"),
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("screen-share-stopped"),
  }),
  z.object({
    ...signalBaseSchema,
    kind: z.literal("hangup"),
  }),
]);

export type CallSignalEnvelope = z.infer<typeof callSignalEnvelopeSchema>;

export const incomingCallNoticeSchema = z.object({
  callId: uuidSchema.optional(),
  conversationId: uuidSchema,
  conversationTitle: z.string().trim().min(1).max(MAX_GROUP_TITLE_LENGTH),
  isGroup: z.boolean(),
  callerId: uuidSchema,
  callerName: z.string().trim().min(1).max(120),
  callerUsername: z.string().trim().min(1).max(30),
  callerAvatarUrl: z.string().nullable().optional(),
  hasVideo: z.boolean().optional(),
  timeoutSeconds: z.number().int().min(10).max(120).optional(),
  sentAt: z.string().min(1),
});

export type IncomingCallNotice = z.infer<typeof incomingCallNoticeSchema>;

export const callTimeoutNoticeSchema = z.object({
  callId: uuidSchema.optional(),
  conversationId: uuidSchema,
  callerId: uuidSchema,
  reason: z.enum(["missed", "timeout", "cancelled"]).default("missed"),
  timedOutAt: z.string().min(1),
  answeredBy: uuidSchema.optional(),
});

export type CallTimeoutNotice = z.infer<typeof callTimeoutNoticeSchema>;

const iceUrlSchema = z
  .string()
  .trim()
  .refine((value) => /^(?:stuns?|turns?):/i.test(value), "URL ICE inválida.");

const iceServerEntrySchema = z.object({
  urls: z.union([iceUrlSchema, z.array(iceUrlSchema).min(1)]),
  username: z.string().optional(),
  credential: z.string().optional(),
});

const iceServersArraySchema = z.array(iceServerEntrySchema).min(1).max(12);

export function resolveWebRtcIceServers(rawJson?: string): RTCIceServer[] {
  const source =
    rawJson !== undefined
      ? rawJson
      : process.env.NEXT_PUBLIC_WEBRTC_ICE_SERVERS_JSON;

  if (!source || !source.trim()) {
    return DEFAULT_WEBRTC_ICE_SERVERS.map((entry) => ({ ...entry }));
  }

  try {
    const parsedJson: unknown = JSON.parse(source);
    const validated = iceServersArraySchema.safeParse(parsedJson);
    if (!validated.success) {
      return DEFAULT_WEBRTC_ICE_SERVERS.map((entry) => ({ ...entry }));
    }

    return validated.data.map((entry) => ({
      urls: entry.urls,
      ...(entry.username !== undefined ? { username: entry.username } : {}),
      ...(entry.credential !== undefined
        ? { credential: entry.credential }
        : {}),
    }));
  } catch {
    return DEFAULT_WEBRTC_ICE_SERVERS.map((entry) => ({ ...entry }));
  }
}

export function parseIceServersPayload(
  payload: unknown,
): RTCIceServer[] | null {
  const servers =
    payload && typeof payload === "object" && "iceServers" in payload
      ? (payload as { iceServers: unknown }).iceServers
      : null;
  const validated = iceServersArraySchema.safeParse(servers);
  if (!validated.success) {
    return null;
  }
  return validated.data.map((entry) => ({
    urls: entry.urls,
    ...(entry.username !== undefined ? { username: entry.username } : {}),
    ...(entry.credential !== undefined ? { credential: entry.credential } : {}),
  }));
}

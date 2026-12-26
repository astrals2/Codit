import {
  MessagingServiceError,
  type ChatMessageItem,
} from "@/modules/messaging/messaging-service-core";

/**
 * Fila local de mensagens de texto escritas sem conexão. Fica no
 * localStorage por usuário e é enviada em ordem quando a rede volta.
 * Anexos, áudio e código não entram na fila: dependem de upload.
 */

export interface ChatOutboxItem {
  /** Vira o `id` da mensagem no banco: reenviar a mesma não cria outra. */
  clientId: string;
  conversationId: string;
  content: string;
  replyToMessageId: string | null;
  queuedAt: string;
}

export const CHAT_OUTBOX_MAX_ITEMS = 50;
/** Nova tentativa enquanto há mensagem parada na fila com a rede ativa. */
export const CHAT_OUTBOX_RETRY_MS = 8_000;

const STORAGE_PREFIX = "codit:chat-outbox:";
/** Armazenamento cheio ou bloqueado: a fila vale enquanto o app está aberto. */
const memoryQueues = new Map<string, ChatOutboxItem[]>();
const changeListeners = new Set<() => void>();

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

function isOutboxItem(value: unknown): value is ChatOutboxItem {
  if (!value || typeof value !== "object") {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    typeof item.clientId === "string" &&
    typeof item.conversationId === "string" &&
    typeof item.content === "string" &&
    item.content.trim().length > 0 &&
    (item.replyToMessageId === null ||
      typeof item.replyToMessageId === "string") &&
    typeof item.queuedAt === "string"
  );
}

export function readChatOutbox(userId: string): ChatOutboxItem[] {
  if (typeof window === "undefined") {
    return [];
  }
  const inMemory = memoryQueues.get(userId);
  if (inMemory) {
    return inMemory;
  }
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isOutboxItem) : [];
  } catch {
    return [];
  }
}

function writeChatOutbox(userId: string, items: ChatOutboxItem[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(storageKey(userId));
    } else {
      window.localStorage.setItem(storageKey(userId), JSON.stringify(items));
    }
    memoryQueues.delete(userId);
  } catch {
    memoryQueues.set(userId, items);
  }
  for (const listener of changeListeners) {
    listener();
  }
}

/** Avisa quando a fila muda, inclusive por outra aba. */
export function subscribeChatOutbox(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(STORAGE_PREFIX)) {
      listener();
    }
  };
  changeListeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    changeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const sentListeners = new Set<(item: ChatMessageItem) => void>();

/** Avisa quando uma mensagem da fila chega ao servidor. */
export function subscribeQueuedMessageSent(
  listener: (item: ChatMessageItem) => void,
): () => void {
  sentListeners.add(listener);
  return () => {
    sentListeners.delete(listener);
  };
}

export function emitQueuedMessageSent(item: ChatMessageItem): void {
  for (const listener of sentListeners) {
    listener(item);
  }
}

export function createClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function enqueueChatOutboxItem(
  userId: string,
  input: Pick<ChatOutboxItem, "conversationId" | "content" | "replyToMessageId"> &
    Partial<Pick<ChatOutboxItem, "clientId">>,
): ChatOutboxItem[] {
  const item: ChatOutboxItem = {
    clientId: input.clientId ?? createClientId(),
    conversationId: input.conversationId,
    content: input.content,
    replyToMessageId: input.replyToMessageId,
    queuedAt: new Date().toISOString(),
  };
  const next = [...readChatOutbox(userId), item].slice(-CHAT_OUTBOX_MAX_ITEMS);
  writeChatOutbox(userId, next);
  return next;
}

export function removeChatOutboxItem(
  userId: string,
  clientId: string,
): ChatOutboxItem[] {
  const next = readChatOutbox(userId).filter((item) => item.clientId !== clientId);
  writeChatOutbox(userId, next);
  return next;
}

/** O servidor não respondeu (sem conexão ou fora do ar), em oposição a uma recusa. */
export function isNetworkSendError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error instanceof MessagingServiceError) {
    const { status } = error;
    return status === 0 || status === 408 || (status ?? 0) > 500;
  }
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    message.includes("failed to fetch") ||
    message.includes("network") ||
    message.includes("load failed")
  );
}

/** Falha que passa sozinha: a mensagem fica na fila. */
function isTemporarySendError(error: unknown): boolean {
  if (isNetworkSendError(error)) {
    return true;
  }
  return (
    error instanceof MessagingServiceError &&
    (error.code === "AUTH_USER_MISMATCH" ||
      error.status === 401 ||
      error.status === 429 ||
      error.status === 500)
  );
}

export interface ChatOutboxFlushResult {
  sent: number;
  dropped: ChatOutboxItem[];
  remaining: ChatOutboxItem[];
}

const flushingUsers = new Set<string>();

/**
 * Envia a fila em ordem, relendo-a a cada passo (a pessoa pode cancelar ou
 * escrever durante o envio). Para na primeira falha passageira; item recusado
 * pelo servidor sai da fila e volta em `dropped` para a interface avisar.
 */
export async function flushChatOutbox(
  userId: string,
  send: (item: ChatOutboxItem) => Promise<void>,
): Promise<ChatOutboxFlushResult> {
  const dropped: ChatOutboxItem[] = [];
  let sent = 0;
  if (!flushingUsers.has(userId)) {
    flushingUsers.add(userId);
    // Com o armazenamento bloqueado o item não sai da fila: não o repete.
    const done = new Set<string>();
    const nextItem = () =>
      readChatOutbox(userId).find((item) => !done.has(item.clientId));
    try {
      for (let item = nextItem(); item; item = nextItem()) {
        try {
          await send(item);
          sent += 1;
        } catch (error) {
          if (isTemporarySendError(error)) {
            break;
          }
          dropped.push(item);
        }
        done.add(item.clientId);
        removeChatOutboxItem(userId, item.clientId);
      }
    } finally {
      flushingUsers.delete(userId);
    }
  }
  return { sent, dropped, remaining: readChatOutbox(userId) };
}

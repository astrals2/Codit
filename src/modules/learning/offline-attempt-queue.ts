import {
  recordLessonAttemptInputSchema,
  type RecordLessonAttemptInput,
} from "@/modules/learning/learning-schemas";

const STORAGE_KEY = "codit:offline-lesson-attempts:v1";
export const MAX_QUEUED_ATTEMPTS = 50;
/** Após este número de falhas sem causa conhecida, a tentativa é descartada para não travar a fila. */
export const MAX_FLUSH_FAILURES = 3;

interface QueuedAttempt {
  id?: string;
  userId: string;
  queuedAt: string;
  input: RecordLessonAttemptInput;
  failures?: number;
}

export interface FlushOptions {
  /** true quando o erro é definitivo (dado inválido, lição removida): descarta na hora. */
  isPermanentError?: (error: unknown) => boolean;
  /** true quando vai passar sozinho (rede, servidor fora, limite por minuto): espera sem contar falha. */
  isTemporaryError?: (error: unknown) => boolean;
}

/** Tentativas guardadas antes de existir `id` se reconhecem pelo conteúdo. */
function attemptKey(item: QueuedAttempt): string {
  return (
    item.id ?? `${item.queuedAt}|${item.input.lessonId}|${item.input.code}`
  );
}

const flushingUsers = new Set<string>();

function readAll(storage: Storage): QueuedAttempt[] {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedAttempt =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as QueuedAttempt).userId === "string" &&
        recordLessonAttemptInputSchema.safeParse((item as QueuedAttempt).input)
          .success,
    );
  } catch {
    return [];
  }
}

function writeAll(storage: Storage, items: QueuedAttempt[]) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Quota cheia: a tentativa offline é descartada, a lição continua utilizável.
  }
}

/** Guarda uma tentativa que não chegou ao servidor. Devolve o id dela na fila. */
export function enqueueOfflineAttempt(
  userId: string,
  input: RecordLessonAttemptInput,
  storage: Storage = window.localStorage,
): string {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const items = readAll(storage);
  items.push({ id, userId, queuedAt: new Date().toISOString(), input });
  writeAll(storage, items.slice(-MAX_QUEUED_ATTEMPTS));
  return id;
}

/** Tira da fila uma tentativa que já foi salva por outro caminho. */
export function discardOfflineAttempt(
  userId: string,
  id: string,
  storage: Storage = window.localStorage,
): void {
  writeAll(
    storage,
    readAll(storage).filter((item) => item.userId !== userId || item.id !== id),
  );
}

export function countOfflineAttempts(
  userId: string,
  storage: Storage = window.localStorage,
): number {
  return readAll(storage).filter((item) => item.userId === userId).length;
}

/**
 * Reenvia as tentativas do usuário em ordem. Erro definitivo descarta a tentativa e
 * segue para a próxima; erro temporário interrompe o envio e guarda tudo; erro sem
 * causa conhecida conta uma falha, e a tentativa sai após `MAX_FLUSH_FAILURES`.
 * Retorna quantas foram enviadas com sucesso (0 se já há um envio em andamento).
 */
export async function flushOfflineAttempts(
  userId: string,
  send: (input: RecordLessonAttemptInput) => Promise<unknown>,
  storage: Storage = window.localStorage,
  options: FlushOptions = {},
): Promise<number> {
  if (flushingUsers.has(userId)) return 0;
  flushingUsers.add(userId);
  let sent = 0;
  // Relê a fila a cada mudança: outra tentativa pode ter entrado durante o envio.
  const settle = (item: QueuedAttempt, next: QueuedAttempt | null) => {
    const key = attemptKey(item);
    writeAll(
      storage,
      readAll(storage).flatMap((current) =>
        current.userId === userId && attemptKey(current) === key
          ? next
            ? [next]
            : []
          : [current],
      ),
    );
  };
  try {
    for (const item of readAll(storage).filter(
      (entry) => entry.userId === userId,
    )) {
      try {
        await send(item.input);
        sent += 1;
        settle(item, null);
      } catch (error) {
        if (options.isPermanentError?.(error)) {
          settle(item, null);
          continue;
        }
        if (!options.isTemporaryError?.(error)) {
          const failures = (item.failures ?? 0) + 1;
          settle(
            item,
            failures < MAX_FLUSH_FAILURES ? { ...item, failures } : null,
          );
        }
        break;
      }
    }
  } finally {
    flushingUsers.delete(userId);
  }
  return sent;
}

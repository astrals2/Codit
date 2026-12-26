import { useCallback, useSyncExternalStore } from "react";

export type RunLogLevel = "log" | "info" | "warn" | "error";

export interface RunLogEntry {
  id: number;
  level: RunLogLevel;
  text: string;
}

/** Acima do limite por execução da prévia (500), para o aviso de corte caber. */
export const MAX_RUN_LOG_ENTRIES = 600;

// Logs vivem fora dos componentes para que console e preview sejam independentes.
const EMPTY_LOGS: readonly RunLogEntry[] = [];
const sessions = new Map<string, readonly RunLogEntry[]>();
const listeners = new Map<string, Set<() => void>>();
let nextEntryId = 1;

function notify(sessionId: string): void {
  listeners.get(sessionId)?.forEach((listener) => listener());
}

export function getRunLogs(sessionId: string): readonly RunLogEntry[] {
  return sessions.get(sessionId) ?? EMPTY_LOGS;
}

/** Acrescenta várias linhas com um único aviso à tela. */
export function appendRunLogs(
  sessionId: string,
  entries: readonly Pick<RunLogEntry, "level" | "text">[],
): void {
  const added = entries.map(({ level, text }) => ({
    id: nextEntryId++,
    level,
    text,
  }));
  sessions.set(
    sessionId,
    [...getRunLogs(sessionId), ...added].slice(-MAX_RUN_LOG_ENTRIES),
  );
  notify(sessionId);
}

export function appendRunLog(
  sessionId: string,
  level: RunLogLevel,
  text: string,
): void {
  appendRunLogs(sessionId, [{ level, text }]);
}

export interface RunOutput {
  info?: string | null;
  stdout?: string | null;
  stderr?: string | null;
  error?: string | null;
}

// Saída de runners sem iframe (Python, SQL, remoto) também chega ao console.
export function appendRunOutput(sessionId: string, output: RunOutput): void {
  const stderr = output.stderr?.trimEnd();
  const error = output.error?.trimEnd();
  const entries: [RunLogLevel, string | undefined][] = [
    ["info", output.info?.trimEnd()],
    ["log", output.stdout?.trimEnd()],
    ["error", stderr],
    ["error", error === stderr ? undefined : error],
  ];
  for (const [level, text] of entries) {
    if (text) appendRunLog(sessionId, level, text);
  }
}

export function clearRunLogs(sessionId: string): void {
  if (!sessions.delete(sessionId)) return;
  notify(sessionId);
}

export function disposeRunSessions(prefix: string): void {
  for (const sessionId of [...sessions.keys()]) {
    if (sessionId.startsWith(prefix)) clearRunLogs(sessionId);
  }
}

export function subscribeRunSession(
  sessionId: string,
  listener: () => void,
): () => void {
  const set = listeners.get(sessionId) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(sessionId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(sessionId);
  };
}

export function useRunLogs(sessionId: string): readonly RunLogEntry[] {
  const subscribe = useCallback(
    (listener: () => void) => subscribeRunSession(sessionId, listener),
    [sessionId],
  );
  return useSyncExternalStore(
    subscribe,
    () => getRunLogs(sessionId),
    () => EMPTY_LOGS,
  );
}

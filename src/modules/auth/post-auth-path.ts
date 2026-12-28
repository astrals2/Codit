/** Caminhos internos para onde o login pode devolver a pessoa. */

const STORAGE_KEY = "codit:auth:next:v1";
const PLACEHOLDER_ORIGIN = "https://codit.invalid";

/** A confirmação por e-mail pode demorar, mas não vale para um acesso de outro dia. */
export const POST_AUTH_PATH_TTL_MS = 60 * 60 * 1000;

/**
 * Só aceita caminhos do próprio app. O navegador descarta tab e quebra de linha
 * ao ler uma URL, então `/\t/host` viraria `//host`: caracteres de controle caem.
 */
export function toSafeInternalPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  try {
    const url = new URL(raw, PLACEHOLDER_ORIGIN);
    return url.origin === PLACEHOLDER_ORIGIN ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

function getStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Guarda o destino antes de sair para o Google, o GitHub ou a confirmação por e-mail. */
export function rememberPostAuthPath(
  raw: string | null | undefined,
  nowMs: number = Date.now(),
): void {
  const storage = getStorage();
  if (!storage) return;
  const path = toSafeInternalPath(raw);
  try {
    if (!path) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, JSON.stringify({ path, savedAt: nowMs }));
  } catch {
    // Sem armazenamento, o login termina no destino padrão.
  }
}

export function consumePostAuthPath(nowMs: number = Date.now()): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    storage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { path?: unknown; savedAt?: unknown };
    const age = nowMs - Number(saved.savedAt);
    if (typeof saved.path !== "string" || !(age >= 0 && age <= POST_AUTH_PATH_TTL_MS)) return null;
    return toSafeInternalPath(saved.path);
  } catch {
    return null;
  }
}

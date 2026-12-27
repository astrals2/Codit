/** Código que o visitante rodou numa lição, guardado só para atravessar o cadastro. */

const STORAGE_KEY = "codit:guest-lesson:v1";

/** Curto de propósito: em computador de laboratório, a próxima pessoa não herda o código. */
export const GUEST_LESSON_CODE_TTL_MS = 60 * 60 * 1000;

function getStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function saveGuestLessonCode(slug: string, code: string, nowMs: number = Date.now()): void {
  try {
    getStorage()?.setItem(STORAGE_KEY, JSON.stringify({ slug, code, savedAt: nowMs }));
  } catch {
    // Sem armazenamento, a lição volta com o código inicial depois do cadastro.
  }
}

/** Lê uma única vez; código de outra lição continua guardado até vencer. */
export function consumeGuestLessonCode(slug: string, nowMs: number = Date.now()): string | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { slug?: unknown; code?: unknown; savedAt?: unknown };
    const age = nowMs - Number(saved.savedAt);
    const isFresh = age >= 0 && age <= GUEST_LESSON_CODE_TTL_MS;
    if (isFresh && saved.slug !== slug) return null;
    storage.removeItem(STORAGE_KEY);
    return isFresh && typeof saved.code === "string" ? saved.code : null;
  } catch {
    return null;
  }
}

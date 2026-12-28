/**
 * Marca local de "pedi para redefinir a senha" (UX-02).
 *
 * O link de recuperação volta por `/auth/callback`, igual ao de confirmação de
 * e-mail. Como o fluxo PKCE exige o mesmo navegador, guardamos aqui a intenção
 * para o callback mandar a pessoa para a tela de nova senha, e não para /conta.
 */

export const PASSWORD_RESET_PATH = "/auth/nova-senha";
export const PASSWORD_RESET_REQUEST_PATH = "/auth/recuperar-senha";

const STORAGE_KEY = "codit.auth.passwordRecoveryRequestedAt";
/** O e-mail de recuperação do Supabase expira em 1 hora por padrão. */
export const PASSWORD_RECOVERY_TTL_MS = 60 * 60 * 1000;

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function markPasswordRecoveryRequested(nowMs: number = Date.now()): void {
  getStorage()?.setItem(STORAGE_KEY, String(nowMs));
}

export function clearPasswordRecoveryRequest(): void {
  getStorage()?.removeItem(STORAGE_KEY);
}

/** Lê a marca sem apagar (deep link nativo decide se aceita o `code`). */
export function hasPendingPasswordRecoveryRequest(nowMs: number = Date.now()): boolean {
  const requestedAt = Number(getStorage()?.getItem(STORAGE_KEY) ?? NaN);
  return (
    Number.isFinite(requestedAt) &&
    nowMs - requestedAt >= 0 &&
    nowMs - requestedAt <= PASSWORD_RECOVERY_TTL_MS
  );
}

/** Lê e apaga a marca; devolve `true` se ainda estava dentro do prazo. */
export function consumePasswordRecoveryRequest(nowMs: number = Date.now()): boolean {
  const storage = getStorage();
  const raw = storage?.getItem(STORAGE_KEY);
  if (!storage || !raw) {
    return false;
  }
  storage.removeItem(STORAGE_KEY);
  const requestedAt = Number(raw);
  return (
    Number.isFinite(requestedAt) &&
    nowMs - requestedAt >= 0 &&
    nowMs - requestedAt <= PASSWORD_RECOVERY_TTL_MS
  );
}

/** Destino depois que o callback cria a sessão. */
export function resolvePostAuthDestination(options: {
  otpType?: string | null | undefined;
  recoveryRequested: boolean;
  /** Tela que pediu o login, já validada por `consumePostAuthPath`. */
  returnPath?: string | null | undefined;
}): string {
  if (options.otpType === "recovery" || options.recoveryRequested) {
    return PASSWORD_RESET_PATH;
  }
  return options.returnPath || "/conta";
}

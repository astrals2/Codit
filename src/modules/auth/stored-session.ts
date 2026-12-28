import type { Session } from "@supabase/supabase-js";
import { AUTH_STORAGE_KEY } from "@/lib/supabase/client";

/**
 * Sessão guardada neste aparelho, mesmo vencida. Serve para a tela não tratar rede ruim como
 * conta desconectada; quem decide se ela ainda vale é o servidor.
 */
export function readStoredSession(): Session | null {
  try {
    const session = JSON.parse(
      window.localStorage.getItem(AUTH_STORAGE_KEY) ?? "null",
    ) as Session | null;
    return session?.access_token && session.refresh_token && session.user?.id ? session : null;
  } catch {
    return null;
  }
}

export function isSessionExpired(session: Session, now = Date.now()): boolean {
  return session.expires_at !== undefined && session.expires_at * 1000 <= now;
}

// Segredo que chegou pelo QR. Sai do endereço (e do histórico) na hora em que a página
// abre e fica só nesta aba, pelo tempo do login.

import {
  COMPANION_ROUTE,
  readCompanionToken,
} from "@/modules/messaging/companion/companion-protocol";

const STORAGE_KEY = "codit:connect:token:v1";
/** O servidor aceita o código por 3 minutos; guardar mais que isso não serve. */
const TOKEN_TTL_MS = 3 * 60_000;

let token: string | null = null;
const listeners = new Set<() => void>();

function publish(next: string | null): void {
  if (next !== token) {
    token = next;
    listeners.forEach((listener) => listener());
  }
}

function readStored(now: number): string | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "null") as {
      token?: unknown;
      savedAt?: unknown;
    } | null;
    const age = now - Number(saved?.savedAt);
    return typeof saved?.token === "string" && age >= 0 && age < TOKEN_TTL_MS
      ? saved.token
      : null;
  } catch {
    return null;
  }
}

function absorb(): void {
  const fromLink = readCompanionToken(window.location.hash);
  if (!fromLink) {
    publish(token ?? readStored(Date.now()));
    return;
  }
  window.history.replaceState(null, "", COMPANION_ROUTE);
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ token: fromLink, savedAt: Date.now() }),
    );
  } catch {
    // Sem armazenamento, quem precisar entrar na conta lê o código de novo.
  }
  publish(fromLink);
}

export const companionTokenStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    window.addEventListener("hashchange", absorb);
    absorb();
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        window.removeEventListener("hashchange", absorb);
      }
    };
  },
  get: (): string | null => token,
  /** Vale uma vez: usado ou recusado, some daqui também. */
  clear(): void {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nada guardado.
    }
    publish(null);
  },
};

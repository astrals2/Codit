// Mantém o Realtime de pé com a janela em segundo plano. O cliente Phoenix
// desiste de reconectar enquanto a página está oculta e só volta quando ela
// reaparece: sem isto, uma oscilação de rede calava mensagens, toques e a
// sinalização da chamada até a pessoa abrir o app de novo.

import { startBackgroundInterval } from "@/lib/background-interval";
import type { CoditSupabaseClient } from "@/lib/supabase/client";

const CHECK_INTERVAL_MS = 5_000;

/** Reconecta o socket se ele caiu e ainda há canais em uso. */
export function reconnectRealtime(client: CoditSupabaseClient): void {
  const { realtime } = client;
  if (
    navigator.onLine === false ||
    realtime.getChannels().length === 0 ||
    realtime.isConnected() ||
    realtime.isConnecting()
  ) {
    return;
  }
  realtime.connect();
}

/** Chrome e Edge não congelam a aba que segura uma trava. */
function holdTabAwake(): () => void {
  const locks = navigator.locks as LockManager | undefined;
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  void locks
    ?.request("codit:keep-awake", { mode: "shared" }, () => held)
    .catch(() => undefined);
  return release;
}

export function keepRealtimeAlive(client: CoditSupabaseClient): () => void {
  const check = () => reconnectRealtime(client);
  const releaseTab = holdTabAwake();
  let stopInterval: (() => void) | null = null;

  // Com a janela à vista o próprio cliente reconecta, com espera progressiva.
  const onVisibilityChange = () => {
    const hidden = document.visibilityState === "hidden";
    if (hidden) {
      stopInterval ??= startBackgroundInterval(check, CHECK_INTERVAL_MS);
      return;
    }
    stopInterval?.();
    stopInterval = null;
  };

  onVisibilityChange();
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("online", check);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("online", check);
    stopInterval?.();
    stopInterval = null;
    releaseTab();
  };
}

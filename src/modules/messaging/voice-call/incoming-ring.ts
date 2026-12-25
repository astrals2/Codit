import { startIncomingCallRingtone } from "@/modules/messaging/webrtc-media";

/** Tempo para o aviso do sistema aparecer antes de a página tocar no lugar dele. */
const SYSTEM_RING_GRACE_MS = 3_000;

/**
 * Toca a chamada recebida. No Android com o app fora da tela quem toca é o aviso
 * do sistema: os dois toques juntos se atropelam.
 */
export function startIncomingRing(conversationId: string): () => void {
  const native = window.CoditNative;
  if (document.visibilityState !== "hidden" || !native?.isNotificationShowing) {
    return startIncomingCallRingtone();
  }
  let stopRingtone: (() => void) | null = null;
  const timer = setTimeout(() => {
    if (!native.isNotificationShowing?.(`call:${conversationId}`)) {
      stopRingtone = startIncomingCallRingtone();
    }
  }, SYSTEM_RING_GRACE_MS);
  return () => {
    clearTimeout(timer);
    stopRingtone?.();
  };
}

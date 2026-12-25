"use client";

import { useEffect, type MutableRefObject } from "react";
import type { VoiceCallSessionManager } from "@/modules/messaging/voice-call-manager";

/**
 * Retoma a chamada assim que a rede ou a janela voltam e avisa os outros quando
 * a página fecha, em vez de esperar os relógios de cada lado.
 */
export function useCallContinuity({
  managerRef,
  leaveVoiceCall,
}: {
  managerRef: MutableRefObject<VoiceCallSessionManager | null>;
  leaveVoiceCall: () => Promise<void>;
}): void {
  useEffect(() => {
    const recover = () => managerRef.current?.recoverConnections();
    const recoverIfVisible = () => {
      if (document.visibilityState === "visible") {
        recover();
      }
    };
    const leave = () => void leaveVoiceCall();

    document.addEventListener("visibilitychange", recoverIfVisible);
    window.addEventListener("online", recover);
    // `capture`: o cliente Realtime também escuta `pagehide` e fecha o socket.
    window.addEventListener("pagehide", leave, { capture: true });
    return () => {
      document.removeEventListener("visibilitychange", recoverIfVisible);
      window.removeEventListener("online", recover);
      window.removeEventListener("pagehide", leave, { capture: true });
    };
  }, [leaveVoiceCall, managerRef]);
}

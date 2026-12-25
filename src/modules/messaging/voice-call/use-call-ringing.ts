"use client";

import { useCallback, useRef, useState } from "react";
import {
  CALL_RINGING_TIMEOUT_MS,
  type IncomingCallNotice,
} from "@/modules/messaging/messaging-schemas";
import { startIncomingRing } from "@/modules/messaging/voice-call/incoming-ring";
import { startOutgoingCallRingback } from "@/modules/messaging/webrtc-media";
import { closeSystemNotification } from "@/modules/notifications/system-notifications";

export function useCallRinging() {
  const incomingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);
  const outgoingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopOutgoingRingtoneRef = useRef<(() => void) | null>(null);
  const ringingConversationRef = useRef<string | null>(null);
  /** Último toque recebido: entrar na chamada por outro caminho também atende. */
  const lastRingRef = useRef<{
    conversationId: string;
    callId: string | null;
    expiresAt: number;
  } | null>(null);

  const [incomingCall, setIncomingCall] = useState<IncomingCallNotice | null>(
    null,
  );
  const [isOutgoingRinging, setIsOutgoingRinging] = useState(false);
  const [ringingDeadlineMs, setRingingDeadlineMs] = useState<number | null>(
    null,
  );

  const stopIncomingRingtone = useCallback(() => {
    stopRingtoneRef.current?.();
    stopRingtoneRef.current = null;
  }, []);

  const clearIncomingTimer = useCallback(() => {
    if (incomingTimerRef.current !== null) {
      clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = null;
    }
  }, []);

  const stopOutgoingRinging = useCallback(() => {
    stopOutgoingRingtoneRef.current?.();
    stopOutgoingRingtoneRef.current = null;
    if (outgoingTimerRef.current !== null) {
      clearTimeout(outgoingTimerRef.current);
      outgoingTimerRef.current = null;
    }
    setIsOutgoingRinging(false);
    setRingingDeadlineMs(null);
  }, []);

  const clearIncomingForConversation = useCallback(
    (conversationId: string) => {
      closeSystemNotification(`call:${conversationId}`);
      // O aviso pode ser de outra conversa: a que está tocando continua.
      if (ringingConversationRef.current !== conversationId) {
        return;
      }
      ringingConversationRef.current = null;
      stopIncomingRingtone();
      clearIncomingTimer();
      setIncomingCall(null);
    },
    [clearIncomingTimer, stopIncomingRingtone],
  );

  const startIncomingAlert = useCallback(
    (notice: IncomingCallNotice, options: { allowToast: boolean; allowSound: boolean }) => {
      const timeoutMs = notice.timeoutSeconds
        ? notice.timeoutSeconds * 1000
        : CALL_RINGING_TIMEOUT_MS;
      stopIncomingRingtone();
      clearIncomingTimer();
      ringingConversationRef.current = notice.conversationId;
      lastRingRef.current = {
        conversationId: notice.conversationId,
        callId: notice.callId ?? null,
        expiresAt: Date.now() + timeoutMs,
      };
      setIncomingCall(options.allowToast ? notice : null);
      if (options.allowSound) {
        stopRingtoneRef.current = startIncomingRing(notice.conversationId);
      }
      incomingTimerRef.current = setTimeout(
        () => clearIncomingForConversation(notice.conversationId),
        timeoutMs,
      );
    },
    [clearIncomingForConversation, clearIncomingTimer, stopIncomingRingtone],
  );

  const isRinging = useCallback(
    (conversationId: string) =>
      ringingConversationRef.current === conversationId,
    [],
  );

  /** Toque desta conversa ainda no ar, mesmo que o aviso já tenha sido fechado. */
  const takePendingRing = useCallback((conversationId: string) => {
    const ring = lastRingRef.current;
    if (ring?.conversationId !== conversationId) {
      return null;
    }
    lastRingRef.current = null;
    return Date.now() < ring.expiresAt ? ring : null;
  }, []);

  const startOutgoingAlert = useCallback(
    (options: { allowSound: boolean; onTimeout: () => void }) => {
      stopOutgoingRinging();
      setIsOutgoingRinging(true);
      setRingingDeadlineMs(Date.now() + CALL_RINGING_TIMEOUT_MS);

      if (options.allowSound) {
        stopOutgoingRingtoneRef.current = startOutgoingCallRingback();
      }

      outgoingTimerRef.current = setTimeout(() => {
        options.onTimeout();
      }, CALL_RINGING_TIMEOUT_MS);
    },
    [stopOutgoingRinging],
  );

  const resetAllRinging = useCallback(() => {
    ringingConversationRef.current = null;
    lastRingRef.current = null;
    clearIncomingTimer();
    stopIncomingRingtone();
    stopOutgoingRingtoneRef.current?.();
    stopOutgoingRingtoneRef.current = null;
    if (outgoingTimerRef.current !== null) {
      clearTimeout(outgoingTimerRef.current);
      outgoingTimerRef.current = null;
    }
  }, [clearIncomingTimer, stopIncomingRingtone]);

  return {
    incomingCall,
    setIncomingCall,
    isOutgoingRinging,
    setIsOutgoingRinging,
    ringingDeadlineMs,
    setRingingDeadlineMs,
    stopOutgoingRinging,
    clearIncomingForConversation,
    startIncomingAlert,
    isRinging,
    takePendingRing,
    startOutgoingAlert,
    resetAllRinging,
  };
}

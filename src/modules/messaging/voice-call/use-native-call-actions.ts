"use client";

// Android: aviso fixo da chamada em curso. Android e desktop: botões dos avisos.

import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import {
  consumeNativePendingCallAnswer,
  startOrUpdateNativeCallNotification,
  stopNativeCallNotification,
  type NativeCallActionDetail,
  type NativeOngoingCallPayload,
} from "@/lib/codit-native-bridge";
import {
  listenToDesktopCallAlert,
  type DesktopCallAlertAction,
} from "@/lib/desktop-background";
import type {
  VoiceCallSessionManager,
  VoiceCallSnapshot,
} from "@/modules/messaging/voice-call-manager";
import { isSafeNotificationHref } from "@/modules/notifications/system-notifications";

export interface NativeCallActionHandlers {
  toggleMute: () => void;
  hangUp: () => void;
  open: (href: string) => void;
  /** Atende a chamada que o app guardou; o evento sozinho não atende nada. */
  answerPending: () => void;
  decline: (conversationId: string) => void;
}

export function handleNativeCallAction(
  detail: NativeCallActionDetail | null | undefined,
  handlers: NativeCallActionHandlers,
  activeConversationId: string | null,
): void {
  switch (detail?.action) {
    case "toggle-mute":
      handlers.toggleMute();
      return;
    case "hangup":
      handlers.hangUp();
      return;
    case "answer":
      handlers.answerPending();
      return;
    case "decline":
      if (detail.conversationId) {
        handlers.decline(detail.conversationId);
      }
      return;
    case "return": {
      const target = detail.conversationId || activeConversationId;
      handlers.open(
        isSafeNotificationHref(detail.linkHref)
          ? detail.linkHref
          : target
            ? `/mensagens?c=${encodeURIComponent(target)}`
            : "/mensagens",
      );
    }
  }
}

export interface DesktopCallAlertHandlers {
  isRinging: (conversationId: string) => boolean;
  open: (href: string) => void;
  answer: (conversationId: string) => void;
  decline: (conversationId: string) => void;
}

/** O aviso do Windows não some quando a chamada acaba: só age se ela ainda toca. */
export function handleDesktopCallAlert(
  { action, conversationId }: DesktopCallAlertAction,
  { isRinging, open, answer, decline }: DesktopCallAlertHandlers,
): void {
  const stillRinging = isRinging(conversationId);
  if (action === "decline") {
    if (stillRinging) {
      decline(conversationId);
    }
  } else if (action === "answer" && stillRinging) {
    answer(conversationId);
  } else {
    open(`/mensagens?c=${encodeURIComponent(conversationId)}`);
  }
}

interface UseNativeCallActionsParams {
  /** Conta e perfil carregados: antes disso não dá para entrar na chamada. */
  isReady: boolean;
  userId: string | null;
  activeCall: VoiceCallSnapshot | null;
  activeCallRef: MutableRefObject<VoiceCallSnapshot | null>;
  engagedConversationRef: MutableRefObject<string | null>;
  managerRef: MutableRefObject<VoiceCallSessionManager | null>;
  routerRef: MutableRefObject<AppRouterInstance>;
  leaveVoiceCall: () => Promise<void>;
  isRinging: (conversationId: string) => boolean;
  answerCall: (conversationId: string) => Promise<void>;
  declineCall: (conversationId: string) => void;
}

export function useNativeCallActions({
  isReady,
  userId,
  activeCall,
  activeCallRef,
  engagedConversationRef,
  managerRef,
  routerRef,
  leaveVoiceCall,
  isRinging,
  answerCall,
  declineCall,
}: UseNativeCallActionsParams): void {
  const remotePeer =
    activeCall && !activeCall.isGroup
      ? activeCall.participants.find((item) => item.userId !== userId)
      : undefined;
  // O snapshot muda a cada fala; a notificação só precisa saber do que mostra.
  const nativeCallKey = activeCall
    ? JSON.stringify({
        conversationId: activeCall.conversationId,
        conversationTitle: activeCall.conversationTitle,
        isGroup: activeCall.isGroup,
        isMuted: activeCall.isMuted,
        cameraEnabled: activeCall.isCameraEnabled,
        participantCount: Math.max(1, activeCall.participants.length),
        startedAtMs: activeCall.startedAt,
        avatarUrl: remotePeer?.avatarUrl ?? null,
        username: remotePeer?.username ?? null,
      } satisfies NativeOngoingCallPayload)
    : null;

  useEffect(() => {
    if (nativeCallKey === null) {
      stopNativeCallNotification();
      return;
    }
    startOrUpdateNativeCallNotification(
      JSON.parse(nativeCallKey) as NativeOngoingCallPayload,
    );
  }, [nativeCallKey]);

  const pendingAnswerRef = useRef<string | null>(null);
  const answerPending = useCallback(() => {
    if (!userId) {
      return;
    }
    const conversationId =
      consumeNativePendingCallAnswer() ?? pendingAnswerRef.current;
    if (!conversationId) {
      return;
    }
    // Já conta como atendida: o app aberto por ela não pode tocar por cima.
    engagedConversationRef.current = conversationId;
    pendingAnswerRef.current = isReady ? null : conversationId;
    if (isReady) {
      void answerCall(conversationId);
    }
  }, [answerCall, engagedConversationRef, isReady, userId]);

  // "Atender" com o app fechado: a página só existe depois do toque.
  useEffect(() => {
    answerPending();
  }, [answerPending]);

  useEffect(() => {
    const onNativeCallAction = (event: Event) => {
      handleNativeCallAction(
        (event as CustomEvent<NativeCallActionDetail>).detail,
        {
          toggleMute: () => managerRef.current?.toggleMute(),
          hangUp: () => void leaveVoiceCall(),
          open: (href) => routerRef.current.push(href),
          answerPending,
          decline: declineCall,
        },
        activeCallRef.current?.conversationId ?? null,
      );
    };
    window.addEventListener("codit:native-call-action", onNativeCallAction);
    return () =>
      window.removeEventListener(
        "codit:native-call-action",
        onNativeCallAction,
      );
  }, [
    activeCallRef,
    answerPending,
    declineCall,
    leaveVoiceCall,
    managerRef,
    routerRef,
  ]);

  useEffect(() => {
    const listening = listenToDesktopCallAlert((detail) =>
      handleDesktopCallAlert(detail, {
        isRinging,
        open: (href) => routerRef.current.push(href),
        answer: (conversationId) => void answerCall(conversationId),
        decline: declineCall,
      }),
    ).catch(() => () => undefined);
    return () => void listening.then((stop) => stop());
  }, [answerCall, declineCall, isRinging, routerRef]);
}

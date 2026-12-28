"use client";

import { resolveAvatarSrc } from "@/modules/profiles/profile-media-service";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { stopNativeCallNotification } from "@/lib/codit-native-bridge";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import {
  CALL_RINGING_TIMEOUT_MS,
  type IncomingCallNotice,
} from "@/modules/messaging/messaging-schemas";
import {
  listUserConversations,
  notifyIncomingCall,
  type ConversationSummary,
} from "@/modules/messaging/messaging-service";
import type {
  VoiceCallSessionManager,
  VoiceCallSnapshot,
} from "@/modules/messaging/voice-call-manager";
import type { CallMediaSource } from "@/modules/messaging/voice-call/voice-call-types";
import { uiFeedback } from "@/lib/feedback/ui-feedback";
import { diffCallFeedback } from "@/modules/messaging/voice-call/call-feedback";
import { callRooms } from "@/modules/messaging/voice-call/call-room-observer";
import { watchRingingCall } from "@/modules/messaging/voice-call/ringing-watch";
import { useCallContinuity } from "@/modules/messaging/voice-call/use-call-continuity";
import { useCallInboxChannel } from "@/modules/messaging/voice-call/use-call-inbox-channel";
import { useCallRinging } from "@/modules/messaging/voice-call/use-call-ringing";
import { useNativeCallActions } from "@/modules/messaging/voice-call/use-native-call-actions";
import { useNotificationsOptional } from "@/modules/notifications/notifications-provider";
import {
  dispatchVoiceCallAnswer,
  dispatchVoiceCallCancel,
  dispatchVoiceCallDecline,
  dispatchVoiceCallPush,
} from "@/modules/notifications/push-notification-service";

/** Tempo para o servidor dizer quem já está na sala antes de tocar para todos. */
const ROSTER_TIMEOUT_MS = 5_000;
/** Quem entrou numa chamada em andamento e não achou ninguém sai sozinho. */
const EMPTY_ROOM_TIMEOUT_MS = 15_000;
/** O servidor ainda lista quem acabou de sair por um instante. */
const ROOM_RESUME_DELAY_MS = 1_500;

export interface JoinCallOptions {
  withVideo?: boolean;
  isAnswering?: boolean;
}

export interface VoiceCallContextValue {
  activeCall: VoiceCallSnapshot | null;
  incomingCall: IncomingCallNotice | null;
  callError: string | null;
  isJoiningCall: boolean;
  isOutgoingRinging: boolean;
  ringingDeadlineMs: number | null;
  joinVoiceCall: (
    summary: ConversationSummary,
    options?: JoinCallOptions,
  ) => Promise<void>;
  leaveVoiceCall: () => Promise<void>;
  toggleMute: () => void;
  toggleDeafen: () => void;
  toggleCamera: () => Promise<void>;
  switchCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  retryMicrophone: () => Promise<void>;
  /** Codit Connect: celular como câmera e microfone desta chamada. */
  connectCompanion: () => Promise<void>;
  approveCompanion: () => Promise<void>;
  disconnectCompanion: () => void;
  selectCallSource: (kind: "camera" | "microphone", source: CallMediaSource) => Promise<void>;
  acceptIncomingCall: (options?: { withVideo?: boolean }) => Promise<void>;
  dismissIncomingCall: () => void;
  clearCallError: () => void;
}

const VoiceCallContext = createContext<VoiceCallContextValue | null>(null);

export function VoiceCallProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, profile, isConfigured, isLoading } = useAuth();
  const notifications = useNotificationsOptional();
  const userId = user?.id ?? null;

  const managerRef = useRef<VoiceCallSessionManager | null>(null);
  const activeCallRef = useRef<VoiceCallSnapshot | null>(null);
  /** Conversa em que a pessoa está entrando ou já está em chamada. */
  const engagedConversationRef = useRef<string | null>(null);
  /** Muda a cada entrada ou saída: invalida o que a entrada anterior esperava. */
  const joinAttemptRef = useRef(0);
  /** Toque que esta pessoa disparou e que ainda pode estar no ar. */
  const outgoingRingRef = useRef<{
    conversationId: string;
    callId: string;
    expiresAt: number;
    pushed: Promise<void>;
    declined?: boolean;
  } | null>(null);
  const resumeRoomRef = useRef<(() => void) | null>(null);
  const notificationsRef = useRef(notifications);
  const routerRef = useRef(router);

  // Com sessão ativa, baixa o gerenciador WebRTC em segundo plano para que
  // atender/iniciar uma chamada não espere o chunk.
  useEffect(() => {
    if (!userId || typeof window === "undefined") {
      return;
    }
    const preload = () => {
      void import("@/modules/messaging/voice-call-manager").catch(
        () => undefined,
      );
    };
    if ("requestIdleCallback" in window) {
      const handle = window.requestIdleCallback(preload, { timeout: 5_000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(preload, 2_000);
    return () => clearTimeout(timer);
  }, [userId]);

  const [activeCall, setActiveCall] = useState<VoiceCallSnapshot | null>(null);
  const [callError, setCallError] = useState<string | null>(null);

  // Sons de entrar/sair/mutar, como em apps de voz.
  const previousCallRef = useRef<VoiceCallSnapshot | null>(null);
  useEffect(() => {
    const event = diffCallFeedback(previousCallRef.current, activeCall);
    previousCallRef.current = activeCall;
    if (event) {
      uiFeedback(event);
    }
  }, [activeCall]);
  const [isJoiningCall, setIsJoiningCall] = useState(false);

  const {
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
  } = useCallRinging();

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const leaveVoiceCall = useCallback(async () => {
    joinAttemptRef.current += 1;
    stopOutgoingRinging();
    const manager = managerRef.current;
    const ring = outgoingRingRef.current;
    const isAlone = (manager?.getSnapshot().participants.length ?? 1) <= 1;
    managerRef.current = null;
    outgoingRingRef.current = null;
    engagedConversationRef.current = null;
    setActiveCall(null);
    setIsJoiningCall(false);
    stopNativeCallNotification();
    const client = getSupabaseClient();
    if (client && ring && isAlone && Date.now() < ring.expiresAt) {
      // Cancelar antes de o toque chegar ao servidor o deixaria tocando.
      const { conversationId, callId, declined } = ring;
      void ring.pushed.then(() =>
        dispatchVoiceCallCancel(conversationId, callId, client, { declined }),
      );
    }
    if (resumeRoomRef.current) {
      setTimeout(resumeRoomRef.current, ROOM_RESUME_DELAY_MS);
      resumeRoomRef.current = null;
    }
    await manager?.leaveCall();
  }, [stopOutgoingRinging]);

  // Para toque e timeout de chamada efetuada assim que outro participante entrar.
  useEffect(() => {
    if (isOutgoingRinging && activeCall && activeCall.participants.length > 1) {
      if (!activeCall.isGroup) {
        outgoingRingRef.current = null;
      }
      void Promise.resolve().then(() => {
        stopOutgoingRinging();
      });
    }
  }, [activeCall, isOutgoingRinging, stopOutgoingRinging]);

  useCallInboxChannel({
    userId,
    isConfigured,
    activeCallRef,
    engagedConversationRef,
    managerRef,
    notificationsRef,
    leaveVoiceCall,
    setCallError,
    startIncomingAlert,
    clearIncomingForConversation,
  });

  useCallContinuity({ managerRef, leaveVoiceCall });

  useEffect(() => {
    callRooms.setViewer(isConfigured ? userId : null);
  }, [isConfigured, userId]);

  useEffect(() => {
    if (!incomingCall || !userId) {
      return;
    }
    const { conversationId } = incomingCall;
    return watchRingingCall({
      rooms: callRooms,
      conversationId,
      userId,
      onEnded: () => clearIncomingForConversation(conversationId),
    });
  }, [clearIncomingForConversation, incomingCall, userId]);

  // Encerrar chamada ao sair da conta.
  useEffect(() => {
    if (!userId) {
      resetAllRinging();
      void Promise.resolve().then(() => {
        void leaveVoiceCall();
        setIsOutgoingRinging(false);
        setRingingDeadlineMs(null);
        setIncomingCall(null);
        setCallError(null);
      });
    }
  }, [
    leaveVoiceCall,
    resetAllRinging,
    setIncomingCall,
    setIsOutgoingRinging,
    setRingingDeadlineMs,
    userId,
  ]);

  // Limpar chamada caso ocorra unmount global.
  useEffect(() => {
    return () => {
      resetAllRinging();
      const manager = managerRef.current;
      managerRef.current = null;
      stopNativeCallNotification();
      if (manager) {
        void manager.leaveCall();
      }
    };
  }, [resetAllRinging]);

  const joinVoiceCall = useCallback(
    async (summary: ConversationSummary, options?: JoinCallOptions) => {
      if (!userId) {
        setCallError("Entre na sua conta para entrar em chamadas.");
        return;
      }

      if (!summary.canSendMessages) {
        setCallError(
          "Apenas amigos aceitos ou grupos ativos podem iniciar chamadas.",
        );
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        setCallError("Integração Supabase não configurada.");
        return;
      }

      const conversationId = summary.conversation.id;
      const otherMemberIds = summary.members
        .map((item) => item.member.user_id)
        .filter((id) => id !== userId);
      // Quem já está em chamada não precisa ser chamado de novo.
      const isJoiningOthers =
        Boolean(options?.isAnswering) ||
        callRooms
          .getRoom(conversationId)
          .participants.some((entry) => otherMemberIds.includes(entry.userId));

      void leaveVoiceCall();
      engagedConversationRef.current = conversationId;
      const attempt = joinAttemptRef.current;
      const isCurrent = () => joinAttemptRef.current === attempt;
      setIsJoiningCall(true);
      setCallError(null);
      clearIncomingForConversation(conversationId);
      notificationsRef.current?.markCallSeen(conversationId);
      const pendingRing = takePendingRing(conversationId);
      if (pendingRing) {
        void dispatchVoiceCallAnswer(conversationId, pendingRing.callId, client);
      }

      const localName =
        profile?.full_name?.trim() ||
        (typeof user?.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : "") ||
        "Estudante Codit";

      const ringOthers = (manager: VoiceCallSessionManager) => {
        const { callId } = manager;
        const hasVideo = Boolean(options?.withVideo);
        outgoingRingRef.current = {
          conversationId,
          callId,
          expiresAt: Date.now() + CALL_RINGING_TIMEOUT_MS,
          pushed: dispatchVoiceCallPush(conversationId, client, {
            callId,
            hasVideo,
          }),
        };
        void notifyIncomingCall(
          userId,
          conversationId,
          { callId, hasVideo },
          client,
        ).catch((error: unknown) => {
          if (isCurrent() && error instanceof Error) {
            setCallError(error.message);
          }
        });

        const notifPrefs = notificationsRef.current?.prefs;
        startOutgoingAlert({
          allowSound:
            !notifPrefs || (!notifPrefs.muteAll && notifPrefs.soundEnabled),
          onTimeout: () => {
            if (
              isCurrent() &&
              !manager.hasEverConnected() &&
              manager.getSnapshot().participants.length <= 1
            ) {
              setCallError("Chamada não atendida (tempo esgotado).");
              void leaveVoiceCall();
            } else {
              stopOutgoingRinging();
            }
          },
        });
      };

      const leaveIfEmpty = (manager: VoiceCallSessionManager) => {
        setTimeout(() => {
          if (
            isCurrent() &&
            !manager.hasEverConnected() &&
            manager.getSnapshot().participants.length <= 1
          ) {
            setCallError("A chamada já tinha terminado.");
            void leaveVoiceCall();
          }
        }, EMPTY_ROOM_TIMEOUT_MS);
      };

      let reportedError: string | null = null;
      try {
        // Carregado sob demanda: o gerenciador WebRTC (~1.5k linhas) fica fora
        // do bundle do layout raiz, que toda rota baixa.
        const { VoiceCallSessionManager: SessionManager } = await import(
          "@/modules/messaging/voice-call-manager"
        );
        if (!isCurrent()) {
          return;
        }
        resumeRoomRef.current = callRooms.suspend(conversationId);
        const manager: VoiceCallSessionManager = new SessionManager({
          client,
          conversationId,
          conversationTitle: summary.displayTitle,
          isGroup: summary.conversation.kind === "group",
          localUser: {
            userId,
            username: profile?.username ?? "codit",
            fullName: localName,
            avatarUrl: resolveAvatarSrc(profile),
          },
          allowedMemberIds: [userId, ...otherMemberIds],
          onStateChange: (snapshot) => {
            if (!isCurrent()) {
              return;
            }
            setActiveCall(snapshot);
            // O aviso de instabilidade some quando a sinalização volta.
            const previousError = reportedError;
            if (snapshot.error !== previousError) {
              reportedError = snapshot.error;
              setCallError((current) =>
                current === previousError || snapshot.error
                  ? snapshot.error
                  : current,
              );
            }
          },
          onSuperseded: () => {
            setCallError("Você entrou nesta chamada em outro aparelho.");
            void leaveVoiceCall();
          },
          onDeclined: () => {
            setCallError("Chamada recusada.");
            if (outgoingRingRef.current) {
              outgoingRingRef.current.declined = true;
            }
            void leaveVoiceCall();
          },
        });
        managerRef.current = manager;

        await manager.start();
        if (options?.withVideo && isCurrent()) {
          await manager.startCamera().catch((error: unknown) => {
            if (isCurrent() && error instanceof Error) {
              setCallError(error.message);
            }
          });
        }
        const hasCompany =
          isJoiningOthers || (await manager.whenRosterKnown(ROSTER_TIMEOUT_MS));
        if (!isCurrent()) {
          return;
        }
        setIsJoiningCall(false);
        if (!hasCompany && otherMemberIds.length > 0) {
          ringOthers(manager);
        } else if (isJoiningOthers) {
          leaveIfEmpty(manager);
        }
      } catch (error) {
        if (!isCurrent()) {
          return;
        }
        void leaveVoiceCall();
        setCallError(
          error instanceof Error
            ? error.message
            : "Não foi possível iniciar a chamada.",
        );
      }
    },
    [
      clearIncomingForConversation,
      leaveVoiceCall,
      profile,
      startOutgoingAlert,
      stopOutgoingRinging,
      takePendingRing,
      user,
      userId,
    ],
  );

  const answerCall = useCallback(
    async (
      conversationId: string,
      options?: { callId?: string | null; withVideo?: boolean },
    ) => {
      const client = getSupabaseClient();
      if (!userId || !client) {
        return;
      }
      const href = `/mensagens?c=${encodeURIComponent(conversationId)}`;
      if (activeCallRef.current?.conversationId === conversationId) {
        router.push(href);
        return;
      }

      engagedConversationRef.current = conversationId;
      const ring = takePendingRing(conversationId);
      clearIncomingForConversation(conversationId);
      void dispatchVoiceCallAnswer(
        conversationId,
        options?.callId ?? ring?.callId,
        client,
      );
      setIsJoiningCall(true);
      const giveUp = (message: string) => {
        engagedConversationRef.current = null;
        setIsJoiningCall(false);
        setCallError(message);
      };
      try {
        const conversations = await listUserConversations(userId, client);
        const target = conversations.find(
          (item) => item.conversation.id === conversationId,
        );
        if (!target || !target.canSendMessages) {
          giveUp("Esta conversa não está mais disponível para chamadas.");
          return;
        }

        router.push(href);
        await joinVoiceCall(target, {
          withVideo: Boolean(options?.withVideo),
          isAnswering: true,
        });
      } catch (error) {
        giveUp(
          error instanceof Error
            ? error.message
            : "Não foi possível atender a chamada.",
        );
      }
    },
    [
      clearIncomingForConversation,
      joinVoiceCall,
      router,
      takePendingRing,
      userId,
    ],
  );

  const acceptIncomingCall = useCallback(
    async (options?: { withVideo?: boolean }) => {
      if (incomingCall) {
        await answerCall(incomingCall.conversationId, {
          callId: incomingCall.callId,
          withVideo: options?.withVideo ?? incomingCall.hasVideo,
        });
      }
    },
    [answerCall, incomingCall],
  );

  const declineCall = useCallback(
    (conversationId: string, callId: string | null = null) => {
      void callRooms.decline(conversationId, callId);
      const client = getSupabaseClient();
      if (client) {
        void dispatchVoiceCallDecline(conversationId, callId, client);
      }
      clearIncomingForConversation(conversationId);
      notificationsRef.current?.markCallSeen(conversationId);
    },
    [clearIncomingForConversation],
  );

  const dismissIncomingCall = useCallback(() => {
    if (incomingCall) {
      declineCall(incomingCall.conversationId, incomingCall.callId);
    }
  }, [declineCall, incomingCall]);

  useNativeCallActions({
    isReady: !isLoading,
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
  });

  const toggleMute = useCallback(() => {
    managerRef.current?.toggleMute();
  }, []);

  const toggleDeafen = useCallback(() => {
    managerRef.current?.toggleDeafen();
  }, []);

  const toggleCamera = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) {
      return;
    }

    try {
      if (activeCallRef.current?.isCameraEnabled) {
        await manager.stopCamera();
      } else {
        await manager.startCamera();
      }
    } catch (error) {
      setCallError(
        error instanceof Error
          ? error.message
          : "Não foi possível alternar a câmera.",
      );
    }
  }, []);

  const switchCamera = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) {
      return;
    }

    try {
      await manager.switchCamera();
    } catch (error) {
      setCallError(
        error instanceof Error
          ? error.message
          : "Não foi possível alternar entre câmera frontal e traseira.",
      );
    }
  }, []);

  const toggleScreenShare = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) {
      return;
    }

    try {
      if (activeCallRef.current?.isScreenSharing) {
        await manager.stopScreenShare();
      } else {
        await manager.startScreenShare();
      }
    } catch (error) {
      setCallError(
        error instanceof Error
          ? error.message
          : "Não foi possível alternar o compartilhamento de tela.",
      );
    }
  }, []);

  const retryMicrophone = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) {
      return;
    }
    await manager.retryMicrophone();
  }, []);

  const connectCompanion = useCallback(async () => {
    await managerRef.current?.connectCompanion();
  }, []);

  const approveCompanion = useCallback(async () => {
    await managerRef.current?.approveCompanion();
  }, []);

  const disconnectCompanion = useCallback(() => {
    managerRef.current?.disconnectCompanion();
  }, []);

  const selectCallSource = useCallback(
    async (kind: "camera" | "microphone", source: CallMediaSource) => {
      await (kind === "camera"
        ? managerRef.current?.selectCameraSource(source)
        : managerRef.current?.selectMicrophoneSource(source));
    },
    [],
  );

  const clearCallError = useCallback(() => {
    managerRef.current?.clearError();
    setCallError(null);
  }, []);

  const value = useMemo<VoiceCallContextValue>(
    () => ({
      activeCall,
      incomingCall,
      callError,
      isJoiningCall,
      isOutgoingRinging,
      ringingDeadlineMs,
      joinVoiceCall,
      leaveVoiceCall,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      switchCamera,
      toggleScreenShare,
      retryMicrophone,
      connectCompanion,
      approveCompanion,
      disconnectCompanion,
      selectCallSource,
      acceptIncomingCall,
      dismissIncomingCall,
      clearCallError,
    }),
    [
      activeCall,
      incomingCall,
      callError,
      isJoiningCall,
      isOutgoingRinging,
      ringingDeadlineMs,
      joinVoiceCall,
      leaveVoiceCall,
      toggleMute,
      toggleDeafen,
      toggleCamera,
      switchCamera,
      toggleScreenShare,
      retryMicrophone,
      connectCompanion,
      approveCompanion,
      disconnectCompanion,
      selectCallSource,
      acceptIncomingCall,
      dismissIncomingCall,
      clearCallError,
    ],
  );

  return (
    <VoiceCallContext.Provider value={value}>
      {children}
    </VoiceCallContext.Provider>
  );
}

export function useVoiceCall(): VoiceCallContextValue {
  const context = useContext(VoiceCallContext);
  if (!context) {
    throw new Error("useVoiceCall precisa ser usado dentro de VoiceCallProvider.");
  }
  return context;
}

"use client";

import { fetchRingingCall } from "@/modules/messaging/voice-call/ringing-recovery";
import { useEffect, type MutableRefObject } from "react";
import {
  emitMessagesChanged,
  subscribeFriendshipsChanged,
  subscribeMessagesChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import {
  callTimeoutNoticeSchema,
  incomingCallNoticeSchema,
  type IncomingCallNotice,
} from "@/modules/messaging/messaging-schemas";
import { translateForScreen } from "@/modules/i18n/i18n-service";
import { listActiveMemberIds } from "@/modules/messaging/messaging-conversations-service";
import { listUserConversations } from "@/modules/messaging/messaging-service";
import type {
  VoiceCallSessionManager,
  VoiceCallSnapshot,
} from "@/modules/messaging/voice-call-manager";
import { shouldDeliverNotification } from "@/modules/notifications/notification-schemas";
import type {
  ChatMessageRowNotificationInput,
  NotificationsContextValue,
} from "@/modules/notifications/notifications-provider";

const MEMBER_CHECK_DELAY_MS = 300;
const MEMBER_CHECK_INTERVAL_MS = 30_000;

interface UseCallInboxChannelParams {
  userId: string | null;
  isConfigured: boolean;
  activeCallRef: MutableRefObject<VoiceCallSnapshot | null>;
  /** Conversa em que a pessoa está entrando ou já está em chamada. */
  engagedConversationRef: MutableRefObject<string | null>;
  managerRef: MutableRefObject<VoiceCallSessionManager | null>;
  notificationsRef: MutableRefObject<NotificationsContextValue | null>;
  leaveVoiceCall: () => Promise<void>;
  setCallError: (error: string | null) => void;
  startIncomingAlert: (
    notice: IncomingCallNotice,
    options: { allowToast: boolean; allowSound: boolean },
  ) => void;
  clearIncomingForConversation: (conversationId: string) => void;
}

export function useCallInboxChannel({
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
}: UseCallInboxChannelParams): void {
  // Escutar inbox pessoal para chamadas recebidas, novas mensagens e alterações RLS.
  useEffect(() => {
    if (!userId || !isConfigured) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let disposed = false;
    let lastCallId: string | null = null;

    const ring = (notice: IncomingCallNotice) => {
      if (
        notice.callerId === userId ||
        engagedConversationRef.current === notice.conversationId ||
        // A mesma chamada chega pelo canal e pelo banco; recusada, não volta.
        (notice.callId && notice.callId === lastCallId)
      ) {
        return;
      }

      const notif = notificationsRef.current;
      const delivery = notif
        ? shouldDeliverNotification(notif.prefs, "voice_call", {
            conversationId: notice.conversationId,
          })
        : { allowFeed: true, allowToast: true, allowSound: true };
      if (!delivery.allowFeed) {
        return;
      }

      lastCallId = notice.callId ?? null;
      notif?.recordIncomingVoiceCall(notice);
      startIncomingAlert(notice, {
        allowToast: delivery.allowToast,
        allowSound: delivery.allowSound,
      });
    };

    // Chamada que começou antes de o app abrir, ou enquanto o canal esteve fora.
    const recoverRinging = () => {
      void fetchRingingCall(userId, client)
        .then((notice) => {
          if (!disposed && notice) {
            ring(notice);
          }
        })
        .catch(() => undefined);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        recoverRinging();
      }
    };

    const buildInboxChannel = () => client
      .channel(`codit:user-inbox:${userId}`, {
        config: { private: true },
      })
      .on("broadcast", { event: "call:incoming" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        const parsed = incomingCallNoticeSchema.safeParse(rawPayload);
        if (parsed.success) {
          ring(parsed.data);
        }
      })
      .on("broadcast", { event: "call:timeout" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        const parsed = callTimeoutNoticeSchema.safeParse(rawPayload);
        if (!parsed.success) {
          return;
        }
        const notice = parsed.data;
        clearIncomingForConversation(notice.conversationId);

        const active = activeCallRef.current;
        // O aviso de "não atendida" vale só para a chamada que ainda toca. Ignora
        // aviso de outra chamada e chamada que já conectou: mutar/trocar fone faz a
        // presença oscilar, e isso não pode derrubar uma ligação em andamento.
        if (
          active &&
          active.conversationId === notice.conversationId &&
          (!notice.callId || notice.callId === active.callId) &&
          !managerRef.current?.hasEverConnected() &&
          active.participants.length <= 1
        ) {
          setCallError("Chamada não atendida (tempo esgotado).");
          void leaveVoiceCall();
        }
      })
      .on("broadcast", { event: "call:cancelled" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        const parsed = callTimeoutNoticeSchema.safeParse(rawPayload);
        if (!parsed.success) {
          return;
        }
        clearIncomingForConversation(parsed.data.conversationId);
      })
      .on("broadcast", { event: "call:answered" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        const parsed = callTimeoutNoticeSchema.safeParse(rawPayload);
        // No grupo, outra pessoa atender não para o toque: ainda dá para entrar.
        if (!parsed.success || parsed.data.answeredBy !== userId) {
          return;
        }
        clearIncomingForConversation(parsed.data.conversationId);
      })
      .on("broadcast", { event: "message:notify" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        emitMessagesChanged();
        notificationsRef.current?.notifyIncomingMessage(rawPayload);
      })
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages" },
        (payload) => {
          emitMessagesChanged();
          const newRow = (payload?.new ?? null) as
            | ChatMessageRowNotificationInput
            | null;
          if (newRow) {
            notificationsRef.current?.notifyIncomingMessageFromRow(newRow);
          }
        },
      );

    recoverRinging();
    document.addEventListener("visibilitychange", onVisibilityChange);
    const closeInbox = openResilientChannel(client, buildInboxChannel, {
      onResume: () => {
        recoverRinging();
        emitMessagesChanged();
      },
    });

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      closeInbox();
    };
  }, [
    activeCallRef,
    engagedConversationRef,
    managerRef,
    clearIncomingForConversation,
    isConfigured,
    leaveVoiceCall,
    notificationsRef,
    setCallError,
    startIncomingAlert,
    userId,
  ]);

  // Se uma amizade for desfeita durante chamada DM, encerrar chamada na hora (RN-501).
  useEffect(() => {
    if (!userId || !isConfigured) {
      return;
    }

    return subscribeFriendshipsChanged(() => {
      const current = activeCallRef.current;
      const manager = managerRef.current;
      if (!current || !manager) {
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      void listUserConversations(userId, client)
        .then((conversations) => {
          const match = conversations.find(
            (item) => item.conversation.id === current.conversationId,
          );
          if (!match || !match.canSendMessages) {
            setCallError(translateForScreen("call.endedConversationUnavailable"));
            void leaveVoiceCall();
            return;
          }
          manager.updateAllowedMembers(
            match.members.map((entry) => entry.member.user_id),
          );
        })
        .catch(() => undefined);
    });
  }, [activeCallRef, isConfigured, leaveVoiceCall, managerRef, setCallError, userId]);

  // Membro removido do grupo sai da chamada: a mídia é direta entre as pessoas, então cada
  // uma corta a própria conexão, sem depender do aplicativo de quem foi removido.
  useEffect(() => {
    const client = getSupabaseClient();
    if (!userId || !isConfigured || !client) {
      return;
    }

    const checkMembers = async () => {
      const current = activeCallRef.current;
      const manager = managerRef.current;
      if (!current || !manager) {
        return;
      }
      const memberIds = await listActiveMemberIds(userId, current.conversationId, client);
      if (managerRef.current !== manager) {
        return;
      }
      if (memberIds.includes(userId)) {
        manager.updateAllowedMembers(memberIds);
        return;
      }
      setCallError(translateForScreen("call.endedConversationUnavailable"));
      await leaveVoiceCall();
    };

    let pending: number | null = null;
    // Falha de rede não derruba a chamada: a próxima conferência resolve.
    const run = () => {
      pending = null;
      void checkMembers().catch(() => undefined);
    };
    // Entrada e saída de membro viram mensagem do sistema no grupo.
    const unsubscribe = subscribeMessagesChanged(() => {
      pending ??= window.setTimeout(run, MEMBER_CHECK_DELAY_MS);
    });
    const interval = window.setInterval(run, MEMBER_CHECK_INTERVAL_MS);
    return () => {
      unsubscribe();
      window.clearInterval(interval);
      if (pending !== null) {
        window.clearTimeout(pending);
      }
    };
  }, [activeCallRef, isConfigured, leaveVoiceCall, managerRef, setCallError, userId]);
}

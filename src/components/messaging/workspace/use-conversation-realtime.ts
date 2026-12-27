"use client";

import { translateForScreen } from "@/modules/i18n/i18n-service";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { onAppInFront } from "@/lib/app-visibility";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import {
  touchUserLastSeen,
  type ConversationSummary,
} from "@/modules/messaging/messaging-service";

const REALTIME_SYNC_DEBOUNCE_MS = 200;

interface UseConversationRealtimeParams {
  selectedId: string | null;
  userId: string | null;
  isConfigured: boolean;
  isOnline: boolean;
  conversationsRef: MutableRefObject<ConversationSummary[]>;
  loadMessages: (conversationId: string) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

export function useConversationRealtime({
  selectedId,
  userId,
  isConfigured,
  isOnline,
  conversationsRef,
  loadMessages,
  refreshWorkspace,
}: UseConversationRealtimeParams) {
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const convChannelRef = useRef<ReturnType<
    NonNullable<ReturnType<typeof getSupabaseClient>>["channel"]
  > | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentAtRef = useRef(0);

  useEffect(() => {
    if (!selectedId || !userId || !isConfigured) {
      return;
    }

    void Promise.resolve().then(() => loadMessages(selectedId));

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    // Broadcast e postgres_changes chegam juntos para a mesma mensagem: agrupa
    // as notificações numa única ressincronização (mescla, sem perder páginas
    // antigas já carregadas).
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const scheduleSync = () => {
      if (disposed || syncTimer !== null) {
        return;
      }
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (disposed) {
          return;
        }
        void loadMessages(selectedId);
        void refreshWorkspace();
      }, REALTIME_SYNC_DEBOUNCE_MS);
    };

    const buildChannel = () =>
      client
        .channel(`codit:conv:${selectedId}`, {
          config: { private: true, broadcast: { self: false, ack: false } },
        })
        .on("broadcast", { event: "chat:message" }, () => {
          setTypingLabel(null);
          scheduleSync();
        })
        .on("broadcast", { event: "chat:typing" }, (event) => {
          const raw =
            event && typeof event === "object" && "payload" in event
              ? (event.payload as { userId?: string; username?: string } | null)
              : null;
          if (!raw || typeof raw.userId !== "string" || raw.userId === userId) {
            return;
          }
          const activeConv = conversationsRef.current.find(
            (item) => item.conversation.id === selectedId,
          );
          const matchedMember = activeConv?.members.find(
            (entry) => entry.member.user_id === raw.userId,
          );
          if (!matchedMember) {
            return;
          }
          const verifiedUsername = matchedMember.profile?.username?.trim();
          if (!verifiedUsername) {
            return;
          }
          setTypingLabel(translateForScreen("messages.typing", { name: verifiedUsername }));
          if (typingTimeoutRef.current !== null) {
            clearTimeout(typingTimeoutRef.current);
          }
          typingTimeoutRef.current = setTimeout(() => {
            setTypingLabel(null);
          }, 2500);
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "chat_messages",
            filter: `conversation_id=eq.${selectedId}`,
          },
          scheduleSync,
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "chat_conversation_members",
            filter: `conversation_id=eq.${selectedId}`,
          },
          () => {
            void refreshWorkspace();
          },
        );
    const closeChannel = openResilientChannel(
      client,
      () => (convChannelRef.current = buildChannel()),
      { onResume: scheduleSync },
    );

    const onNativeReplySync = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: string }>).detail;
      if (!detail?.conversationId || detail.conversationId === selectedId) {
        scheduleSync();
      }
    };
    window.addEventListener("codit:native-reply-sent", onNativeReplySync);
    window.addEventListener("online", scheduleSync);
    const stopWatchingFront = onAppInFront(scheduleSync);

    return () => {
      disposed = true;
      if (syncTimer !== null) {
        clearTimeout(syncTimer);
      }
      window.removeEventListener("codit:native-reply-sent", onNativeReplySync);
      window.removeEventListener("online", scheduleSync);
      stopWatchingFront();
      convChannelRef.current = null;
      if (typingTimeoutRef.current !== null) {
        clearTimeout(typingTimeoutRef.current);
      }
      setTypingLabel(null);
      closeChannel();
    };
  }, [
    conversationsRef,
    isConfigured,
    loadMessages,
    refreshWorkspace,
    selectedId,
    userId,
  ]);

  // Atualizar last_seen_at periodicamente enquanto a tela de mensagens está ativa.
  useEffect(() => {
    if (!userId || !isConfigured || !isOnline) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    void touchUserLastSeen(client);
    const interval = setInterval(() => {
      void touchUserLastSeen(client);
    }, 60_000);
    return () => clearInterval(interval);
  }, [isConfigured, isOnline, userId]);

  const broadcastMessageUpdate = useCallback(() => {
    void convChannelRef.current?.send({
      type: "broadcast",
      event: "chat:message",
      payload: { at: Date.now() },
    });
  }, []);

  const broadcastTyping = useCallback(
    (username: string) => {
      const now = Date.now();
      if (
        !convChannelRef.current ||
        !userId ||
        now - lastTypingSentAtRef.current < 1800
      ) {
        return;
      }
      lastTypingSentAtRef.current = now;
      void convChannelRef.current.send({
        type: "broadcast",
        event: "chat:typing",
        payload: { userId, username },
      });
    },
    [userId],
  );

  return {
    typingLabel,
    broadcastMessageUpdate,
    broadcastTyping,
  };
}

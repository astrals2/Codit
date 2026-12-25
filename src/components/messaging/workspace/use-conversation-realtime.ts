"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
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
  loadSelectedMessages: (
    conversationId: string,
    options?: { mode?: "replace" | "merge" },
  ) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  onResetEmptyConversation: () => void;
}

export function useConversationRealtime({
  selectedId,
  userId,
  isConfigured,
  isOnline,
  conversationsRef,
  loadSelectedMessages,
  refreshWorkspace,
  onResetEmptyConversation,
}: UseConversationRealtimeParams) {
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const convChannelRef = useRef<ReturnType<
    NonNullable<ReturnType<typeof getSupabaseClient>>["channel"]
  > | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentAtRef = useRef(0);

  useEffect(() => {
    if (!selectedId || !userId || !isConfigured) {
      void Promise.resolve().then(() => {
        onResetEmptyConversation();
        setTypingLabel(null);
      });
      return;
    }

    void Promise.resolve().then(() => loadSelectedMessages(selectedId));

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
        void loadSelectedMessages(selectedId, { mode: "merge" });
        void refreshWorkspace();
      }, REALTIME_SYNC_DEBOUNCE_MS);
    };

    const buildChannel = () =>
      client
        .channel(`codit:conv:${selectedId}`, {
          config: { private: true, broadcast: { self: false, ack: false } },
        })
        .on("broadcast", { event: "chat:message" }, scheduleSync)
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
          setTypingLabel(`@${verifiedUsername} está digitando...`);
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
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        scheduleSync();
      }
    };
    window.addEventListener("codit:native-reply-sent", onNativeReplySync);
    window.addEventListener("online", scheduleSync);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      if (syncTimer !== null) {
        clearTimeout(syncTimer);
      }
      window.removeEventListener("codit:native-reply-sent", onNativeReplySync);
      window.removeEventListener("online", scheduleSync);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      convChannelRef.current = null;
      if (typingTimeoutRef.current !== null) {
        clearTimeout(typingTimeoutRef.current);
      }
      closeChannel();
    };
  }, [
    conversationsRef,
    isConfigured,
    loadSelectedMessages,
    onResetEmptyConversation,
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

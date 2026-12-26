"use client";

import { useEffect } from "react";
import {
  normalizeFenceLanguage,
  parseFencedCode,
} from "@/components/messaging/workspace/inline-format";
import { emitAppToast } from "@/lib/app-toast";
import { onAppInFront } from "@/lib/app-visibility";
import { emitMessagesChanged } from "@/lib/social-events";
import {
  getSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  CHAT_OUTBOX_RETRY_MS,
  emitQueuedMessageSent,
  flushChatOutbox,
  readChatOutbox,
  subscribeChatOutbox,
  type ChatOutboxItem,
} from "@/modules/messaging/chat-outbox";
import {
  sendCodeConversationMessage,
  sendConversationMessage,
  type ChatMessageItem,
} from "@/modules/messaging/messaging-service";

function sendQueuedMessage(
  userId: string,
  item: ChatOutboxItem,
  client: CoditSupabaseClient,
): Promise<ChatMessageItem> {
  const options = {
    replyToMessageId: item.replyToMessageId,
    messageId: item.clientId,
  };
  const fenced = parseFencedCode(item.content);
  return fenced
    ? sendCodeConversationMessage(
        userId,
        item.conversationId,
        {
          code: fenced.code,
          language: normalizeFenceLanguage(fenced.language),
        },
        client,
        options,
      )
    : sendConversationMessage(
        userId,
        item.conversationId,
        item.content,
        client,
        options,
      );
}

/** Envia as mensagens escritas sem conexão em qualquer tela, não só em Mensagens. */
export function ChatOutboxSync() {
  const { user, isConfigured } = useAuth();
  const { t } = useI18n();
  const isOnline = useIsOnline();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || !isConfigured || !isOnline) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    const flush = async () => {
      if (readChatOutbox(userId).length === 0) {
        return;
      }
      const { sent, dropped } = await flushChatOutbox(userId, async (item) => {
        emitQueuedMessageSent(await sendQueuedMessage(userId, item, client));
      });
      if (sent > 0) {
        emitMessagesChanged();
      }
      if (dropped.length > 0) {
        emitAppToast({
          tone: "error",
          title: t("chat.outbox.refusedTitle"),
          detail:
            dropped.length === 1
              ? t("chat.outbox.refusedOne")
              : t("chat.outbox.refusedMany", { count: dropped.length }),
        });
      }
    };
    const run = () => void flush();

    run();
    const stopWatchingQueue = subscribeChatOutbox(run);
    const stopWatchingFront = onAppInFront(run);
    const retry = setInterval(run, CHAT_OUTBOX_RETRY_MS);
    return () => {
      stopWatchingQueue();
      stopWatchingFront();
      clearInterval(retry);
    };
  }, [isConfigured, isOnline, t, userId]);

  return null;
}

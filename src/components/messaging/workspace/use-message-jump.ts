"use client";

import { useCallback, useEffect, useState } from "react";
import type { LoadOlderResult } from "@/components/messaging/workspace/use-thread-messages";
import type { ChatMessageItem } from "@/modules/messaging/messaging-service";

const HIGHLIGHT_MS = 1_800;

interface UseMessageJumpParams {
  conversationId: string | null;
  isReady: boolean;
  messages: ReadonlyArray<ChatMessageItem>;
  loadOlder: (untilId: string) => Promise<LoadOlderResult>;
  openConversation: (conversationId: string) => void;
  scrollToMessage: (messageId: string) => boolean;
  onNotFound: () => void;
}

/**
 * Leva a uma mensagem citada, fixada, salva ou achada na busca, carregando o
 * histórico (e a conversa) se ela ainda não está na tela.
 */
export function useMessageJump({
  conversationId,
  isReady,
  messages,
  loadOlder,
  openConversation,
  scrollToMessage,
  onNotFound,
}: UseMessageJumpParams) {
  const [target, setTarget] = useState<{
    conversationId: string;
    messageId: string;
  } | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);

  const isHere = isReady && target?.conversationId === conversationId;
  const isLoaded =
    isHere && messages.some((item) => item.message.id === target?.messageId);

  useEffect(() => {
    if (!target || !isHere || isLoaded) {
      return;
    }
    let cancelled = false;
    void loadOlder(target.messageId).then((result) => {
      if (cancelled || result === "done") {
        return;
      }
      setTarget(null);
      if (result === "missing") {
        onNotFound();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isHere, isLoaded, loadOlder, onNotFound, target]);

  useEffect(() => {
    if (!target || !isLoaded) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      setTarget(null);
      if (scrollToMessage(target.messageId)) {
        setHighlightedMessageId(target.messageId);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isLoaded, scrollToMessage, target]);

  useEffect(() => {
    if (!highlightedMessageId) {
      return;
    }
    const timer = window.setTimeout(
      () => setHighlightedMessageId(null),
      HIGHLIGHT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [highlightedMessageId]);

  const jumpToMessage = useCallback(
    (targetConversationId: string, messageId: string) => {
      setTarget({ conversationId: targetConversationId, messageId });
      openConversation(targetConversationId);
    },
    [openConversation],
  );

  return { highlightedMessageId, jumpToMessage };
}

"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import {
  mergeLatestMessagePage,
  MESSAGE_PAGE_SIZE,
} from "@/components/messaging/workspace/messages-formatters";
import { isAppInFront } from "@/lib/app-visibility";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  listConversationMessages,
  markConversationRead,
  type ChatMessageItem,
} from "@/modules/messaging/messaging-service";

/** Ao procurar uma mensagem antiga: páginas maiores, até 1.000 mensagens. */
const JUMP_PAGE_SIZE = 200;
const JUMP_MAX_PAGES = 5;

interface ThreadState {
  conversationId: string | null;
  items: ChatMessageItem[];
  hasMore: boolean;
  status: "loading" | "ready" | "failed";
}

function emptyThread(conversationId: string | null): ThreadState {
  return { conversationId, items: [], hasMore: false, status: "loading" };
}

/** `missing`: o histórico foi lido e a mensagem procurada não está nele. */
export type LoadOlderResult = "done" | "missing" | "failed";

function includesMessage(items: ChatMessageItem[], messageId: string): boolean {
  return items.some((item) => item.message.id === messageId);
}

interface UseThreadMessagesParams {
  userId: string | null;
  isConfigured: boolean;
  conversationId: string | null;
  onLoadError: (message: string) => void;
  onLoaded: () => void;
  onRead: (conversationId: string) => void;
  /** Chamado logo antes de o histórico entrar no topo. */
  onBeforePrepend: () => void;
}

/**
 * Mensagens da conversa aberta. Toda resposta e toda alteração valem só para a
 * conversa em que começaram: trocar de conversa no meio não mistura as duas.
 */
export function useThreadMessages({
  userId,
  isConfigured,
  conversationId,
  onLoadError,
  onLoaded,
  onRead,
  onBeforePrepend,
}: UseThreadMessagesParams) {
  const [thread, setThread] = useState<ThreadState>(() =>
    emptyThread(conversationId),
  );
  if (thread.conversationId !== conversationId) {
    setThread(emptyThread(conversationId));
  }
  const [loadingOlderOf, setLoadingOlderOf] = useState<string | null>(null);

  const threadRef = useRef(thread);
  const olderRequestRef = useRef<{ id: string; done: Promise<boolean> } | null>(
    null,
  );
  const loadSeqRef = useRef(0);
  const appliedLoadRef = useRef(0);
  // Confirmadas pelo servidor, mas que uma leitura iniciada antes do envio
  // ainda não traz: entram de novo até aparecerem na página.
  const recentlySentRef = useRef<Map<string, ChatMessageItem[]>>(new Map());

  useLayoutEffect(() => {
    threadRef.current = emptyThread(conversationId);
  }, [conversationId]);

  const updateThread = useCallback(
    (
      targetId: string | null,
      change: (current: ThreadState) => ThreadState,
    ) => {
      if (threadRef.current.conversationId !== targetId) {
        return;
      }
      threadRef.current = change(threadRef.current);
      setThread(threadRef.current);
    },
    [],
  );

  const setMessages = useCallback(
    (action: SetStateAction<ChatMessageItem[]>) => {
      updateThread(conversationId, (current) => ({
        ...current,
        items: typeof action === "function" ? action(current.items) : action,
      }));
    },
    [conversationId, updateThread],
  );

  const addSentMessage = useCallback(
    (item: ChatMessageItem) => {
      const { id, conversation_id: targetId } = item.message;
      recentlySentRef.current.set(targetId, [
        ...(recentlySentRef.current.get(targetId) ?? []),
        item,
      ]);
      updateThread(targetId, (current) =>
        includesMessage(current.items, id)
          ? current
          : { ...current, items: [...current.items, item] },
      );
    },
    [updateThread],
  );

  const loadMessages = useCallback(
    async (targetId: string) => {
      const client = getSupabaseClient();
      if (!userId || !isConfigured || !client) {
        return;
      }
      const seq = (loadSeqRef.current += 1);
      updateThread(targetId, (current) =>
        current.status === "failed"
          ? { ...current, status: "loading" }
          : current,
      );
      try {
        const page = await listConversationMessages(
          userId,
          targetId,
          { limit: MESSAGE_PAGE_SIZE },
          client,
        );
        // Uma leitura mais nova já chegou: esta traria mensagens a menos.
        if (
          threadRef.current.conversationId !== targetId ||
          seq < appliedLoadRef.current
        ) {
          return;
        }
        appliedLoadRef.current = seq;
        const missing = (recentlySentRef.current.get(targetId) ?? []).filter(
          (item) => !includesMessage(page, item.message.id),
        );
        recentlySentRef.current.set(targetId, missing);
        const latest = missing.length > 0 ? [...page, ...missing] : page;
        updateThread(targetId, (current) => {
          const items = mergeLatestMessagePage(
            current.items,
            latest,
            MESSAGE_PAGE_SIZE,
          );
          return {
            ...current,
            items,
            hasMore:
              items === latest
                ? page.length >= MESSAGE_PAGE_SIZE
                : current.hasMore,
            status: "ready",
          };
        });
        onLoaded();
        // Recibo de leitura só quando a pessoa está de fato vendo a conversa.
        if (isAppInFront()) {
          await markConversationRead(userId, targetId, client).catch(
            () => false,
          );
          onRead(targetId);
        }
      } catch (error) {
        if (threadRef.current.conversationId !== targetId) {
          return;
        }
        updateThread(targetId, (current) =>
          current.status === "loading"
            ? { ...current, status: "failed" }
            : current,
        );
        onLoadError(
          error instanceof Error
            ? error.message
            : "Não foi possível carregar as mensagens desta conversa.",
        );
      }
    },
    [isConfigured, onLoadError, onLoaded, onRead, updateThread, userId],
  );

  const fetchOlder = useCallback(
    async (targetId: string, untilId?: string) => {
      const client = getSupabaseClient();
      const oldest = threadRef.current.items[0]?.message;
      if (!userId || !client || !oldest || !threadRef.current.hasMore) {
        return;
      }
      const limit = untilId ? JUMP_PAGE_SIZE : MESSAGE_PAGE_SIZE;
      const maxPages = untilId ? JUMP_MAX_PAGES : 1;
      let older: ChatMessageItem[] = [];
      let hasMore = true;
      for (let pages = 0; hasMore && pages < maxPages; pages += 1) {
        const cursor = older[0]?.message ?? oldest;
        const page = await listConversationMessages(
          userId,
          targetId,
          { limit, before: { createdAt: cursor.created_at, id: cursor.id } },
          client,
        );
        older = [...page, ...older];
        hasMore = page.length >= limit;
        if (untilId && includesMessage(page, untilId)) {
          break;
        }
      }
      // Uma ressincronização pode ter recomeçado a lista: colar aqui abriria um buraco.
      if (
        threadRef.current.conversationId !== targetId ||
        threadRef.current.items[0]?.message.id !== oldest.id
      ) {
        return;
      }
      onBeforePrepend();
      updateThread(targetId, (current) => ({
        ...current,
        items: [...older, ...current.items],
        hasMore,
      }));
    },
    [onBeforePrepend, updateThread, userId],
  );

  /** Carrega a página anterior; com `untilId`, quantas forem precisas até achá-la. */
  const loadOlder = useCallback(
    async (untilId?: string): Promise<LoadOlderResult> => {
      const targetId = threadRef.current.conversationId;
      const isSettled = () =>
        !untilId ||
        threadRef.current.conversationId !== targetId ||
        includesMessage(threadRef.current.items, untilId);
      const running = olderRequestRef.current;
      if (running && running.id === targetId) {
        if (!untilId) {
          return "done";
        }
        await running.done;
        if (isSettled()) {
          return "done";
        }
      }
      if (!targetId) {
        return "done";
      }
      const request = {
        id: targetId,
        done: fetchOlder(targetId, untilId).then(
          () => true,
          (error: unknown) => {
            if (threadRef.current.conversationId === targetId) {
              onLoadError(
                error instanceof Error
                  ? error.message
                  : "Não foi possível carregar mensagens anteriores.",
              );
            }
            return false;
          },
        ),
      };
      olderRequestRef.current = request;
      setLoadingOlderOf(targetId);
      const ok = await request.done;
      if (olderRequestRef.current === request) {
        olderRequestRef.current = null;
        setLoadingOlderOf(null);
      }
      if (!ok) {
        return "failed";
      }
      return isSettled() ? "done" : "missing";
    },
    [fetchOlder, onLoadError],
  );

  return {
    messages: thread.items,
    threadStatus: thread.status,
    hasMoreMessages: thread.hasMore,
    loadingOlderMessages:
      loadingOlderOf !== null && loadingOlderOf === conversationId,
    setMessages,
    addSentMessage,
    loadMessages,
    loadOlder,
  };
}

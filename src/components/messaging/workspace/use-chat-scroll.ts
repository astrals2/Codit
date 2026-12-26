"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

/** Até esta distância do fim, a pessoa está acompanhando a conversa. */
const FOLLOW_DISTANCE_PX = 120;
/** A partir daqui aparece o botão de voltar ao fim. */
const AWAY_DISTANCE_PX = 480;

/** Quantas mensagens entraram no fim (histórico carregado no topo não conta). */
export function countNewAtEnd(
  known: ReadonlySet<string>,
  itemKeys: ReadonlyArray<string>,
): number {
  let added = 0;
  for (let i = itemKeys.length - 1; i >= 0; i -= 1) {
    if (known.has(itemKeys[i]!)) {
      break;
    }
    added += 1;
  }
  return added;
}

/**
 * Mantém a conversa no fim enquanto a pessoa acompanha, inclusive quando uma
 * imagem carrega ou o teclado abre, sem puxar quem está lendo o histórico.
 */
export function useChatScroll(conversationId: string | null) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const followingRef = useRef(true);
  const knownKeysRef = useRef<ReadonlySet<string>>(new Set());
  const heldRef = useRef<{ height: number; top: number } | null>(null);
  const [isAway, setIsAway] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);
  const [trackedId, setTrackedId] = useState(conversationId);
  if (trackedId !== conversationId) {
    setTrackedId(conversationId);
    setIsAway(false);
    setUnseenCount(0);
  }

  const pinToEnd = useCallback(() => {
    const node = nodeRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, []);

  const scrollToEnd = useCallback(() => {
    followingRef.current = true;
    setIsAway(false);
    setUnseenCount(0);
    pinToEnd();
  }, [pinToEnd]);

  const containerRef = useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      if (!node) {
        return undefined;
      }
      const handleScroll = () => {
        const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
        followingRef.current = distance <= FOLLOW_DISTANCE_PX;
        setIsAway(distance > AWAY_DISTANCE_PX);
        if (followingRef.current) {
          setUnseenCount(0);
        }
      };
      const observer = new ResizeObserver(() => {
        if (followingRef.current) {
          pinToEnd();
        }
      });
      node.addEventListener("scroll", handleScroll, { passive: true });
      observer.observe(node);
      if (node.firstElementChild) {
        observer.observe(node.firstElementChild);
      }
      return () => {
        node.removeEventListener("scroll", handleScroll);
        observer.disconnect();
        nodeRef.current = null;
      };
    },
    [pinToEnd],
  );

  useLayoutEffect(() => {
    knownKeysRef.current = new Set();
    heldRef.current = null;
    followingRef.current = true;
  }, [conversationId]);

  /** Chamar num `useLayoutEffect` sempre que a lista de mensagens mudar. */
  const trackItems = useCallback(
    (itemKeys: ReadonlyArray<string>) => {
      const added = countNewAtEnd(knownKeysRef.current, itemKeys);
      knownKeysRef.current = new Set(itemKeys);
      const node = nodeRef.current;
      const held = heldRef.current;
      heldRef.current = null;

      if (added === 0) {
        if (held && node) {
          node.scrollTop = node.scrollHeight - held.height + held.top;
        }
      } else if (followingRef.current || added === itemKeys.length) {
        scrollToEnd();
      } else {
        setUnseenCount((count) => count + added);
      }
    },
    [scrollToEnd],
  );

  /** Chamar logo antes de o histórico entrar no topo: a leitura não sai do lugar. */
  const holdPosition = useCallback(() => {
    const node = nodeRef.current;
    if (node) {
      heldRef.current = { height: node.scrollHeight, top: node.scrollTop };
    }
  }, []);

  const scrollToMessage = useCallback((messageId: string): boolean => {
    const node = nodeRef.current;
    const target = node?.querySelector(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (!node || !target) {
      return false;
    }
    const rect = target.getBoundingClientRect();
    const offset =
      rect.top -
      node.getBoundingClientRect().top -
      Math.max(0, (node.clientHeight - rect.height) / 2);
    const isFar = Math.abs(offset) > node.clientHeight * 3;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    followingRef.current = false;
    node.scrollTo({
      top: node.scrollTop + offset,
      behavior: isFar || reduceMotion ? "auto" : "smooth",
    });
    return true;
  }, []);

  return {
    containerRef,
    scrollToEnd,
    trackItems,
    holdPosition,
    scrollToMessage,
    showScrollToEnd: isAway || unseenCount > 0,
    unseenCount,
  };
}

"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";

/** Abaixo disto a tela mostra a lista ou a conversa, nunca as duas (`md` do Tailwind). */
const SIDE_BY_SIDE_QUERY = "(min-width: 48rem)";

interface ThreadHistoryState {
  /** A lista está logo atrás no histórico: voltar leva a ela. */
  coditOverList?: boolean;
}

function readHistoryState(): ThreadHistoryState {
  const state: unknown = window.history.state;
  return {
    coditOverList: (state as ThreadHistoryState | null)?.coditOverList === true,
  };
}

/**
 * A conversa aberta vive só no endereço (`?c=`). Assim o Voltar do aparelho, um
 * aviso tocado e a página recarregada concordam sobre o que está na tela.
 */
export function useOpenConversation() {
  const openId = useSearchParams().get("c");

  const openConversation = useCallback((conversationId: string) => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("c") === conversationId) {
      return;
    }
    const isOnList = !params.has("c") && !params.has("dm");
    params.delete("dm");
    params.set("c", conversationId);
    if (isOnList && !window.matchMedia(SIDE_BY_SIDE_QUERY).matches) {
      window.history.pushState({ coditOverList: true }, "", `?${params}`);
    } else {
      window.history.replaceState(readHistoryState(), "", `?${params}`);
    }
  }, []);

  const closeConversation = useCallback(() => {
    if (readHistoryState().coditOverList) {
      window.history.back();
    } else {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, []);

  return { openId, openConversation, closeConversation };
}

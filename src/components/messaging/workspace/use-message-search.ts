"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  searchConversationMessages,
  type ChatMessageItem,
} from "@/modules/messaging/messaging-service";

interface UseMessageSearchParams {
  userId: string | null;
  conversationId: string | null;
  isOnline: boolean;
  onError: (message: string) => void;
}

export function useMessageSearch({
  userId,
  conversationId,
  isOnline,
  onError,
}: UseMessageSearchParams) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChatMessageItem[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState<string | null>(null);
  const conversationRef = useRef(conversationId);

  useEffect(() => {
    conversationRef.current = conversationId;
    return () => {
      setSearchOpen(false);
      setSearchQuery("");
      setSearchResults([]);
      setSearchedQuery(null);
    };
  }, [conversationId]);

  async function handleSearchMessages(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!userId || !conversationId || !isOnline) {
      return;
    }
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchedQuery(null);
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setSearchingMessages(true);
    try {
      const results = await searchConversationMessages(
        userId,
        conversationId,
        trimmed,
        30,
        client,
      );
      if (conversationRef.current === conversationId) {
        setSearchResults(results);
        setSearchedQuery(trimmed);
      }
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : "Não foi possível pesquisar mensagens.",
      );
    } finally {
      setSearchingMessages(false);
    }
  }

  function toggleSearch() {
    setSearchOpen((prev) => !prev);
    if (searchOpen) {
      setSearchQuery("");
      setSearchResults([]);
      setSearchedQuery(null);
    }
  }

  return {
    searchOpen,
    searchQuery,
    setSearchQuery,
    searchResults,
    searchingMessages,
    searchFoundNothing:
      searchedQuery !== null &&
      searchedQuery === searchQuery.trim() &&
      searchResults.length === 0,
    handleSearchMessages,
    toggleSearch,
  };
}

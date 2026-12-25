"use client";

import Link from "next/link";
import { uiFeedback } from "@/lib/feedback/ui-feedback";
import {
  ForwardMessageModal,
} from "@/components/messaging/workspace/forward-message-modal";
import {
  useChatAttachments,
} from "@/components/messaging/workspace/use-chat-attachments";
import {
  useChatOutbox,
} from "@/components/messaging/workspace/use-chat-outbox";
import {
  useMessageActions,
} from "@/components/messaging/workspace/use-message-actions";
import {
  useSharedProjectViewer,
} from "@/components/messaging/workspace/use-shared-project-viewer";
import {
  useMessageSearch,
} from "@/components/messaging/workspace/use-message-search";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { parseFencedCode } from "@/components/messaging/workspace/inline-format";
import {
  readDraft,
  useConversationDraft,
  writeDraft,
} from "@/components/messaging/workspace/use-conversation-draft";
import { SavedMessagesDrawer } from "@/components/messaging/workspace/saved-messages-drawer";
import { emitAppToast, emitUndoableToast } from "@/lib/app-toast";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  listSavedMessageIds,
  setMessageSaved,
} from "@/modules/roadmap/roadmap-service";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { CreateGroupModal } from "@/components/messaging/create-group-modal";
import { GroupMembersModal } from "@/components/messaging/group-members-modal";
import {
  ConversationListSidebar,
} from "@/components/messaging/workspace/conversation-list-sidebar";
import {
  MessageComposer,
} from "@/components/messaging/workspace/message-composer";
import {
  MessageThreadPanel,
} from "@/components/messaging/workspace/message-thread-panel";
import {
  filterConversationsList,
  mergeLatestMessagePage,
  withReplyPreview,
  MESSAGE_PAGE_SIZE,
  type InboxFilter,
} from "@/components/messaging/workspace/messages-formatters";
import {
  NewDirectModal,
} from "@/components/messaging/workspace/new-direct-modal";
import {
  useConversationRealtime,
} from "@/components/messaging/workspace/use-conversation-realtime";
import { ProjectViewerModal } from "@/components/social/project-viewer-modal";
import { ReportBlockModal } from "@/components/social/report-block-modal";
import { SkeletonList } from "@/components/ui/skeleton";
import {
  emitMessagesChanged,
  emitOpenFriendshipsDrawer,
  subscribeFriendshipsChanged,
  subscribeMessagesChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { ModerationTargetType } from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { MAX_GROUP_MEMBERS } from "@/modules/messaging/messaging-schemas";
import {
  addGroupMembers,
  createGroupConversation,
  getOrCreateDirectConversation,
  leaveOrRemoveGroupMember,
  listConversationMessages,
  listUserConversations,
  markConversationRead,
  renameGroupConversation,
  sendConversationMessage,
  type ChatMessageItem,
  type ConversationSummary,
} from "@/modules/messaging/messaging-service";
import {
  isNetworkSendError,
  type ChatOutboxItem,
} from "@/modules/messaging/chat-outbox";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import { useWatchCallRooms } from "@/modules/messaging/voice-call/call-room-observer";
import {
  useNotificationsOptional,
} from "@/modules/notifications/notifications-provider";
import {
  listUserFriendships,
  type FriendshipListItem,
} from "@/modules/social/social-service";

/** Cada grupo observado abre um canal do Realtime. */
const MAX_WATCHED_GROUP_CALLS = 20;

export function MessagesWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedConversationId = searchParams.get("c");
  const requestedDirectFriendId = searchParams.get("dm");

  const isOnline = useIsOnline();
  const { user, profile, isLoading: isAuthLoading, isConfigured } = useAuth();
  const { t } = useI18n();
  const userId = user?.id ?? null;

  const {
    activeCall,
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
    clearCallError,
  } = useVoiceCall();
  const notifications = useNotificationsOptional();

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [friends, setFriends] = useState<FriendshipListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    requestedConversationId,
  );
  const [mobileView, setMobileView] = useState<"list" | "thread">(
    requestedConversationId || requestedDirectFriendId ? "thread" : "list",
  );

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [conversationFilter, setConversationFilter] = useState("");
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");
  const [messageInput, setMessageInput] = useState("");
  const [showEmojiTray, setShowEmojiTray] = useState(false);

  const [isInitialLoading, setIsInitialLoading] =
    useState<boolean>(isConfigured);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  // Textos já saídos do composer e ainda no ar: aparecem na conversa na hora
  // e são enviados em série para preservar a ordem.
  const [inFlightMessages, setInFlightMessages] = useState<ChatOutboxItem[]>([]);
  const sendChainRef = useRef<Promise<void>>(Promise.resolve());
  // Mensagens confirmadas pelo servidor que uma recarga ainda pode não trazer
  // (leitura iniciada antes do insert); entram de novo até aparecerem na página.
  const recentlySentRef = useRef<Map<string, ChatMessageItem[]>>(new Map());
  const selectedIdRef = useRef<string | null>(null);
  const [creatingDirect, setCreatingDirect] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [newDirectModalOpen, setNewDirectModalOpen] = useState(false);
  const [newDirectSearch, setNewDirectSearch] = useState("");
  const [createGroupModalOpen, setCreateGroupModalOpen] = useState(false);
  const [membersModalOpen, setMembersModalOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessageItem | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    targetType: ModerationTargetType;
    targetId: string;
    targetLabel: string;
    blockUserId?: string | undefined;
  } | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const skipNextAutoScrollRef = useRef(false);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledDmRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const conversationsRef = useRef<ConversationSummary[]>([]);
  const messagesConversationIdRef = useRef<string | null>(null);
  const seenConversationIdsRef = useRef<Set<string>>(new Set());

  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    conversationsRef.current = conversations;
    // Quem foi removido de um grupo (ou saiu em outro dispositivo) deixa de ver
    // a conversa na lista: fecha o painel para encerrar o canal em tempo real.
    // Só vale para conversas que já apareceram na lista, para não fechar um
    // grupo recém-criado antes de a lista ser recarregada.
    if (
      selectedId &&
      seenConversationIdsRef.current.has(selectedId) &&
      !conversations.some((item) => item.conversation.id === selectedId)
    ) {
      seenConversationIdsRef.current.delete(selectedId);
      void Promise.resolve().then(() => setSelectedId(null));
    }
    for (const item of conversations) {
      seenConversationIdsRef.current.add(item.conversation.id);
    }
  }, [conversations, selectedId]);

  const refreshWorkspace = useCallback(async () => {
    if (!userId || !isConfigured) {
      setConversations([]);
      setFriends([]);
      setIsInitialLoading(false);
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setIsInitialLoading(false);
      return;
    }

    try {
      const [conversationsData, friendshipsBundle] = await Promise.all([
        listUserConversations(userId, client),
        listUserFriendships(userId, client),
      ]);

      setConversations(conversationsData);
      setFriends(friendshipsBundle.friends);
      setWorkspaceError(null);
    } catch (error) {
      setWorkspaceError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar suas mensagens.",
      );
    } finally {
      setIsInitialLoading(false);
    }
  }, [isConfigured, userId]);

  useEffect(() => {
    if (!isConfigured || isAuthLoading) {
      return;
    }

    void Promise.resolve().then(() => refreshWorkspace());
    const unsubFriends = subscribeFriendshipsChanged(() => {
      void refreshWorkspace();
    });
    const unsubMessages = subscribeMessagesChanged(() => {
      void refreshWorkspace();
    });

    return () => {
      unsubFriends();
      unsubMessages();
    };
  }, [isAuthLoading, isConfigured, refreshWorkspace]);

  useEffect(() => {
    if (requestedConversationId) {
      void Promise.resolve().then(() => {
        setSelectedId(requestedConversationId);
        setMobileView("thread");
      });
    }
  }, [requestedConversationId]);

  useEffect(() => {
    if (
      !requestedDirectFriendId ||
      !userId ||
      !isConfigured ||
      isAuthLoading ||
      handledDmRef.current === requestedDirectFriendId
    ) {
      return;
    }

    handledDmRef.current = requestedDirectFriendId;
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    void getOrCreateDirectConversation(userId, requestedDirectFriendId, client)
      .then(async (conversationId) => {
        await refreshWorkspace();
        setSelectedId(conversationId);
        setMobileView("thread");
        router.replace(`/mensagens?c=${encodeURIComponent(conversationId)}`);
      })
      .catch((error) => {
        setWorkspaceError(
          error instanceof Error
            ? error.message
            : "Não foi possível abrir a conversa com este amigo.",
        );
      });
  }, [
    isAuthLoading,
    isConfigured,
    refreshWorkspace,
    requestedDirectFriendId,
    router,
    userId,
  ]);

  const selectedSummary = useMemo(
    () =>
      conversations.find((item) => item.conversation.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  // Grupos mais recentes e a conversa aberta mostram quem já está em chamada.
  const selectedConversationId = selectedSummary?.conversation.id;
  const watchedCallRoomIds = useMemo(
    () => [
      ...conversations
        .filter((item) => item.conversation.kind === "group")
        .slice(0, MAX_WATCHED_GROUP_CALLS)
        .map((item) => item.conversation.id),
      ...(selectedConversationId ? [selectedConversationId] : []),
    ],
    [conversations, selectedConversationId],
  );
  useWatchCallRooms(watchedCallRoomIds);

  // Conversa aberta no celular: a barra inferior some (CSS em globals.css) e
  // volta quando o aluno sai para a lista ou para outra aba.
  const threadOpen = mobileView === "thread" && Boolean(selectedSummary);
  useEffect(() => {
    const root = document.documentElement;
    if (threadOpen) root.setAttribute("data-chat-thread-open", "true");
    else root.removeAttribute("data-chat-thread-open");
    return () => root.removeAttribute("data-chat-thread-open");
  }, [threadOpen]);

  const {
    searchOpen,
    searchQuery,
    setSearchQuery,
    searchResults,
    searchingMessages,
    handleSearchMessages,
    toggleSearch,
  } = useMessageSearch({
    userId,
    conversationId: selectedSummary?.conversation.id ?? null,
    isOnline,
    onError: setWorkspaceError,
  });

  const {
    viewingSharedProject,
    setViewingSharedProject,
    loadingSharedProjectId,
    handleOpenSharedProject,
  } = useSharedProjectViewer(userId, setWorkspaceError);

  const lastOwnMessageId = useMemo(() => {
    if (!userId) {
      return null;
    }
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i]?.message;
      if (msg && msg.message_type !== "system" && msg.sender_id === userId) {
        return msg.id;
      }
    }
    return null;
  }, [messages, userId]);

  useEffect(() => {
    notifications?.setActiveViewedConversationId(
      selectedSummary?.conversation.id ?? null,
    );
    return () => {
      notifications?.setActiveViewedConversationId(null);
    };
  }, [notifications, selectedSummary?.conversation.id]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const withRecentlySent = useCallback(
    (conversationId: string, items: ChatMessageItem[]): ChatMessageItem[] => {
      const sent = recentlySentRef.current.get(conversationId);
      if (!sent?.length) {
        return items;
      }
      const loadedIds = new Set(items.map((item) => item.message.id));
      const missing = sent.filter((item) => !loadedIds.has(item.message.id));
      if (missing.length === 0) {
        recentlySentRef.current.delete(conversationId);
        return items;
      }
      recentlySentRef.current.set(conversationId, missing);
      return [...items, ...missing];
    },
    [],
  );

  const loadSelectedMessages = useCallback(
    async (
      conversationId: string,
      options?: { mode?: "replace" | "merge" },
    ) => {
      if (!userId || !isConfigured) {
        return;
      }
      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      // "merge" (ressincronização em tempo real) substitui só a página mais
      // recente e preserva as mensagens antigas já carregadas pelo scroll.
      const merge =
        options?.mode === "merge" &&
        messagesConversationIdRef.current === conversationId;
      if (!merge) {
        setLoadingMessages(true);
      }
      try {
        const loaded = await listConversationMessages(
          userId,
          conversationId,
          { limit: MESSAGE_PAGE_SIZE },
          client,
        );
        const items = withRecentlySent(conversationId, loaded);
        if (merge) {
          setMessages((current) =>
            mergeLatestMessagePage(current, items, MESSAGE_PAGE_SIZE),
          );
        } else {
          messagesConversationIdRef.current = conversationId;
          setMessages(items);
          setHasMoreMessages(items.length >= MESSAGE_PAGE_SIZE);
        }
        // Recibo de leitura só quando a pessoa está de fato vendo a conversa.
        if (
          typeof document !== "undefined" &&
          document.visibilityState !== "visible"
        ) {
          return;
        }
        await markConversationRead(userId, conversationId, client).catch(
          () => false,
        );
        setConversations((current) =>
          current.map((item) =>
            item.conversation.id === conversationId
              ? { ...item, unreadCount: 0 }
              : item,
          ),
        );
      } catch (error) {
        setWorkspaceError(
          error instanceof Error
            ? error.message
            : "Não foi possível carregar as mensagens desta conversa.",
        );
      } finally {
        if (!merge) {
          setLoadingMessages(false);
        }
      }
    },
    [isConfigured, userId, withRecentlySent],
  );

  const loadOlderMessages = useCallback(async () => {
    if (
      !userId ||
      !selectedId ||
      !isConfigured ||
      loadingOlderMessages ||
      !hasMoreMessages ||
      messages.length === 0
    ) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    const oldest = messages[0];
    if (!oldest) {
      return;
    }

    const container = messagesContainerRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    const prevScrollTop = container?.scrollTop ?? 0;

    setLoadingOlderMessages(true);
    try {
      const older = await listConversationMessages(
        userId,
        selectedId,
        {
          limit: MESSAGE_PAGE_SIZE,
          before: {
            createdAt: oldest.message.created_at,
            id: oldest.message.id,
          },
        },
        client,
      );

      setHasMoreMessages(older.length >= MESSAGE_PAGE_SIZE);
      if (older.length > 0) {
        skipNextAutoScrollRef.current = true;
        setMessages((current) => {
          const existingIds = new Set(current.map((item) => item.message.id));
          const uniqueOlder = older.filter(
            (item) => !existingIds.has(item.message.id),
          );
          return [...uniqueOlder, ...current];
        });

        requestAnimationFrame(() => {
          const el = messagesContainerRef.current;
          if (el) {
            el.scrollTop = el.scrollHeight - prevScrollHeight + prevScrollTop;
          }
        });
      }
    } catch (error) {
      setWorkspaceError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar mensagens anteriores.",
      );
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [
    hasMoreMessages,
    isConfigured,
    loadingOlderMessages,
    messages,
    selectedId,
    userId,
  ]);

  const handleResetEmptyConversation = useCallback(() => {
    messagesConversationIdRef.current = null;
    setMessages([]);
  }, []);

  const { typingLabel, broadcastMessageUpdate, broadcastTyping } =
    useConversationRealtime({
      selectedId,
      userId,
      isConfigured,
      isOnline,
      conversationsRef,
      loadSelectedMessages,
      refreshWorkspace,
      onResetEmptyConversation: handleResetEmptyConversation,
    });

  const {
    outbox,
    enqueueMessage,
    handleCancelPendingMessage,
  } = useChatOutbox({
    userId,
    isOnline,
    isConfigured,
    selectedId,
    loadSelectedMessages,
    refreshWorkspace,
    broadcastMessageUpdate,
    setWorkspaceError,
  });

  const {
    openReactionPickerId,
    setOpenReactionPickerId,
    editingMessageId,
    setEditingMessageId,
    editingDraft,
    setEditingDraft,
    savingEdit,
    forwardItem,
    setForwardItem,
    forwarding,
    handleDeleteMessage,
    handleForwardMessage,
    handlePinMessage,
    handleStartEditMessage,
    handleSaveMessageEdit,
    handleToggleReaction,
  } = useMessageActions({
    userId,
    isOnline,
    selectedSummary,
    messages,
    setMessages,
    replyTarget,
    setReplyTarget,
    setWorkspaceError,
    broadcastMessageUpdate,
    refreshWorkspace,
  });

  useConversationDraft({
    userId,
    conversationId: selectedId,
    messageInput,
    setMessageInput,
  });

  // Mensagens salvas (sincronizadas) e apagar com "Desfazer".
  const [savedMessageIds, setSavedMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const pendingJumpRef = useRef<{ conversationId: string; messageId: string } | null>(null);

  useEffect(() => {
    if (!userId || !isConfigured) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    listSavedMessageIds(userId, client)
      .then((ids) => {
        if (!cancelled) setSavedMessageIds(ids);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId, isConfigured]);

  function handleToggleSaveMessage(messageId: string, saved: boolean, conversationId?: string) {
    const client = getSupabaseClient();
    const targetConversation = conversationId ?? selectedSummary?.conversation.id;
    if (!client || !userId || !targetConversation) return;
    setSavedMessageIds((current) => {
      const next = new Set(current);
      if (saved) next.add(messageId);
      else next.delete(messageId);
      return next;
    });
    uiFeedback(saved ? "toggleOn" : "toggleOff");
    setMessageSaved(
      { userId, messageId, conversationId: targetConversation, saved },
      client,
    )
      .then(() => {
        if (saved) {
          emitAppToast({
            tone: "success",
            title: t("chat.saved.toast"),
            detail: t("chat.saved.toastDetail"),
            durationMs: 2600,
          });
        }
      })
      .catch((error: unknown) => {
        setSavedMessageIds((current) => {
          const next = new Set(current);
          if (saved) next.delete(messageId);
          else next.add(messageId);
          return next;
        });
        setWorkspaceError(
          error instanceof Error ? error.message : t("chat.saved.failed"),
        );
      });
  }

  function handleDeleteWithUndo(messageId: string) {
    setHiddenMessageIds((current) => new Set(current).add(messageId));
    const unhide = () =>
      setHiddenMessageIds((current) => {
        const next = new Set(current);
        next.delete(messageId);
        return next;
      });
    emitUndoableToast({
      title: t("chat.delete.toast"),
      detail: t("chat.delete.toastDetail"),
      undoLabel: t("toast.undo"),
      onUndo: unhide,
      onCommit: async () => {
        await handleDeleteMessage(messageId);
        unhide();
      },
    });
  }

  function handleOpenSavedMessage(conversationId: string, messageId: string) {
    setSavedDrawerOpen(false);
    pendingJumpRef.current = { conversationId, messageId };
    setSelectedId(conversationId);
    setMobileView("thread");
  }

  const [fileDragActive, setFileDragActive] = useState(false);
  const fileDragDepthRef = useRef(0);

  function hasDraggedFiles(event: DragEvent<HTMLElement>): boolean {
    return Array.from(event.dataTransfer?.types ?? []).includes("Files");
  }

  function handleThreadDragEnter(event: DragEvent<HTMLElement>) {
    if (!hasDraggedFiles(event) || !selectedSummary || !isOnline) return;
    event.preventDefault();
    fileDragDepthRef.current += 1;
    setFileDragActive(true);
  }

  function handleThreadDragLeave(event: DragEvent<HTMLElement>) {
    if (!hasDraggedFiles(event)) return;
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setFileDragActive(false);
  }

  function handleThreadDrop(event: DragEvent<HTMLElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    fileDragDepthRef.current = 0;
    setFileDragActive(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) void handleDroppedFiles(files);
  }

  function handleComposerPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    void handleDroppedFiles(files);
  }

  const {
    codeComposerOpen,
    setCodeComposerOpen,
    codeLanguage,
    setCodeLanguage,
    codeFilename,
    setCodeFilename,
    codeContent,
    setCodeContent,
    projectPickerOpen,
    setProjectPickerOpen,
    myProjects,
    loadingMyProjects,
    uploadingImage,
    uploadingFile,
    voiceRecorderOpen,
    setVoiceRecorderOpen,
    uploadingAudio,
    imageInputRef,
    fileInputRef,
    handleSendCodeMessage,
    sendFencedCode,
    handleDroppedFiles,
    handleImageFileSelected,
    handleAttachmentFileSelected,
    handleSendVoiceRecording,
    handleOpenProjectPicker,
    handleShareProject,
  } = useChatAttachments({
    userId,
    isOnline,
    selectedSummary,
    sendingMessage,
    setSendingMessage,
    messageInput,
    setMessageInput,
    replyTarget,
    setReplyTarget,
    setShowEmojiTray,
    setMessages,
    setWorkspaceError,
    broadcastMessageUpdate,
    refreshWorkspace,
  });

  useEffect(() => {
    void Promise.resolve().then(() => {
      setReplyTarget(null);
      setEditingMessageId(null);
      setEditingDraft("");
      setHasMoreMessages(false);
    });
  }, [selectedId, setEditingDraft, setEditingMessageId]);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    // Rola só a lista: scrollIntoView também move a página, o que no celular
    // desloca o composer com o teclado aberto.
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, outbox.length, inFlightMessages.length, selectedId]);

  const totalUnreadCount = useMemo(
    () => conversations.reduce((sum, item) => sum + item.unreadCount, 0),
    [conversations],
  );

  const filteredConversations = useMemo(
    () =>
      filterConversationsList(conversations, inboxFilter, conversationFilter),
    [conversationFilter, conversations, inboxFilter],
  );

  const filteredDirectFriends = useMemo(() => {
    const query = newDirectSearch.trim().toLowerCase().replace(/^@+/, "");
    if (!query) {
      return friends;
    }
    return friends.filter(
      ({ profile: friendProfile }) =>
        friendProfile.username.toLowerCase().includes(query) ||
        friendProfile.full_name.toLowerCase().includes(query),
    );
  }, [friends, newDirectSearch]);

  async function handleStartDirectConversation(friendId: string) {
    if (!userId || !isOnline) {
      setWorkspaceError("Conecte-se à internet para iniciar uma conversa.");
      return;
    }

    const existingDm = conversations.find(
      (item) =>
        item.conversation.kind === "direct" && item.directPeer?.id === friendId,
    );
    if (existingDm) {
      setNewDirectModalOpen(false);
      setSelectedId(existingDm.conversation.id);
      setMobileView("thread");
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setCreatingDirect(true);
    setWorkspaceError(null);
    try {
      const conversationId = await getOrCreateDirectConversation(
        userId,
        friendId,
        client,
      );
      setNewDirectModalOpen(false);
      await refreshWorkspace();
      setSelectedId(conversationId);
      setMobileView("thread");
    } catch (error) {
      setWorkspaceError(
        error instanceof Error
          ? error.message
          : "Não foi possível abrir a conversa com este amigo.",
      );
    } finally {
      setCreatingDirect(false);
    }
  }

  async function handleCreateGroup(title: string, memberIds: string[]) {
    if (!userId || !isOnline) {
      setWorkspaceError("Conecte-se à internet para criar um grupo.");
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setCreatingGroup(true);
    setWorkspaceError(null);
    try {
      const groupId = await createGroupConversation(
        userId,
        { title, memberIds },
        client,
      );
      setCreateGroupModalOpen(false);
      await refreshWorkspace();
      setSelectedId(groupId);
      setMobileView("thread");
      emitMessagesChanged();
    } catch (error) {
      setWorkspaceError(
        error instanceof Error
          ? error.message
          : "Não foi possível criar o grupo.",
      );
    } finally {
      setCreatingGroup(false);
    }
  }

  function handleMessageInputChange(nextValue: string) {
    setMessageInput(nextValue);
    if (profile?.username && nextValue.trim()) {
      broadcastTyping(profile.username);
    }
  }

  async function sendTextPayload(rawContent: string, clearComposer: boolean) {
    if (!userId || !selectedSummary || sendingMessage) {
      return;
    }

    const trimmed = rawContent.trim();
    if (!trimmed) {
      return;
    }

    // Mensagem inteira entre ``` vira bloco de código com destaque.
    const fenced = isOnline ? parseFencedCode(trimmed) : null;
    if (fenced) {
      if (await sendFencedCode(fenced.code, fenced.language)) {
        uiFeedback("send");
        setShowEmojiTray(false);
      }
      return;
    }

    const activeReply = replyTarget;
    const conversationId = selectedSummary.conversation.id;
    const conversationTitle = selectedSummary.displayTitle;
    // Sem rede, a mensagem vai para a fila local e sai quando a conexão voltar.
    const queueForLater = () => {
      enqueueMessage({
          conversationId,
          content: trimmed,
          replyToMessageId: activeReply?.message.id ?? null,
      });
      if (clearComposer) {
        setMessageInput("");
        setShowEmojiTray(false);
        setReplyTarget(null);
      }
    };

    if (!isOnline) {
      queueForLater();
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    // Envio otimista: o composer libera na hora e a mensagem aparece como
    // "enviando" até o servidor confirmar.
    const clientId = `inflight:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    if (clearComposer) {
      setMessageInput("");
      setShowEmojiTray(false);
      setReplyTarget(null);
    }
    setInFlightMessages((current) => [
      ...current,
      {
        clientId,
        conversationId,
        content: trimmed,
        replyToMessageId: activeReply?.message.id ?? null,
        queuedAt: new Date().toISOString(),
      },
    ]);
    setWorkspaceError(null);
    uiFeedback("send");

    const run = async () => {
      try {
        const created = await sendConversationMessage(
          userId,
          conversationId,
          trimmed,
          client,
          activeReply ? { replyToMessageId: activeReply.message.id } : undefined,
        );
        const createdWithReply = withReplyPreview(created, activeReply);
        recentlySentRef.current.set(conversationId, [
          ...(recentlySentRef.current.get(conversationId) ?? []),
          createdWithReply,
        ]);
        if (messagesConversationIdRef.current === conversationId) {
          setMessages((current) =>
            current.some((item) => item.message.id === created.message.id)
              ? current
              : [...current, createdWithReply],
          );
        }
        broadcastMessageUpdate();
        void refreshWorkspace().then(() => emitMessagesChanged());
      } catch (error) {
        if (isNetworkSendError(error)) {
          enqueueMessage({
            conversationId,
            content: trimmed,
            replyToMessageId: activeReply?.message.id ?? null,
          });
          return;
        }
        const reason =
          error instanceof Error
            ? error.message
            : "Não foi possível enviar a mensagem.";
        const stillHere = selectedIdRef.current === conversationId;
        setWorkspaceError(
          stillHere
            ? reason
            : `Mensagem não enviada em ${conversationTitle}: ${reason}`,
        );
        // Devolve o texto ao composer (ou ao rascunho da conversa de origem,
        // se a pessoa já trocou de conversa) para não perder o que foi escrito.
        if (clearComposer) {
          if (stillHere) {
            setMessageInput((current) => (current.trim() ? current : rawContent));
            setReplyTarget((current) => current ?? activeReply);
          } else if (!readDraft(userId, conversationId).trim()) {
            writeDraft(userId, conversationId, rawContent);
          }
        }
      } finally {
        setInFlightMessages((current) =>
          current.filter((item) => item.clientId !== clientId),
        );
      }
    };

    const next = sendChainRef.current.then(run);
    sendChainRef.current = next;
    await next;
  }

  async function handleSendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    composerRef.current?.focus();
    await sendTextPayload(messageInput, true);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Bloco ``` aberto: Enter quebra linha até a cerca ser fechada.
    const insideOpenFence =
      messageInput.trimStart().startsWith("```") && !parseFencedCode(messageInput);
    if (event.key === "Enter" && !event.shiftKey && !insideOpenFence) {
      event.preventDefault();
      void handleSendMessage();
    }
  }

  function handleInsertEmoji(emoji: string) {
    setMessageInput((current) => `${current}${emoji}`);
    setShowEmojiTray(false);
    composerRef.current?.focus();
  }

  // Depois de abrir uma mensagem salva, rola até ela quando a conversa carregar.
  useEffect(() => {
    const jump = pendingJumpRef.current;
    if (!jump || jump.conversationId !== selectedId) return;
    if (!messages.some((item) => item.message.id === jump.messageId)) return;
    pendingJumpRef.current = null;
    window.requestAnimationFrame(() => scrollToMessage(jump.messageId));
  }, [messages, selectedId]);

  function scrollToMessage(targetMessageId: string) {
    const container = messagesContainerRef.current;
    const node = container?.querySelector<HTMLElement>(
      `[data-message-id="${targetMessageId}"]`,
    );
    if (!node) {
      setWorkspaceError(
        "A mensagem original é mais antiga. Role para cima para carregar o histórico.",
      );
      return;
    }
    node.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(targetMessageId);
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMessageId((cur) => (cur === targetMessageId ? null : cur));
    }, 1800);
  }

  if (!isConfigured) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-6 text-sm text-[var(--text-primary)]">
          <h1 className="text-lg font-bold">Mensagens indisponíveis</h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)] sm:text-sm">
            Configure{" "}
            <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
            <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> no{" "}
            <code className="font-mono">.env.local</code> para habilitar o chat
            entre amigos, grupos e chamadas de voz.
          </p>
        </div>
      </main>
    );
  }

  if (isAuthLoading || isInitialLoading) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-10">
        <SkeletonList count={4} label="Carregando suas mensagens..." />
      </main>
    );
  }

  if (!userId) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <section className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 text-center ">
          <div className="flex justify-center">
            <OctopyBadge
              size={64}
              variant="headphones"
              decorative={false}
              className="rounded-lg "
            />
          </div>
          <h1 className="text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
            Mensagens, Grupos e Voz no Codit
          </h1>
          <p className="mx-auto max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
            Entre na sua conta para conversar com seus amigos aceitos, criar
            grupos de até {MAX_GROUP_MEMBERS} pessoas e fazer chamadas de voz
            com compartilhamento de tela.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/auth"
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
            >
              Entrar / Criar conta
            </Link>
            <Link
              href="/comunidade"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              Explorar Comunidade
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const activeCallInSelected =
    selectedSummary &&
    activeCall?.conversationId === selectedSummary.conversation.id
      ? activeCall
      : null;

  return (
    <main className="codit-messages-viewport flex w-full flex-col overflow-hidden px-0 py-0">
      {workspaceError ? (
        <div
          role="alert"
          className="mx-3 my-2 flex items-center justify-between gap-3 rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] sm:mx-0"
        >
          <span>{workspaceError}</span>
          <button
            type="button"
            onClick={() => setWorkspaceError(null)}
            className="shrink-0 font-semibold text-[var(--accent-primary-hover)] hover:underline"
          >
            Fechar
          </button>
        </div>
      ) : null}

      {callError && !activeCallInSelected ? (
        <div
          role="alert"
          className="mx-3 my-2 flex items-center justify-between gap-3 rounded-lg border border-[var(--accent-primary)]/45 bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] sm:mx-0"
        >
          <span>{callError}</span>
          <button
            type="button"
            onClick={clearCallError}
            className="shrink-0 font-semibold text-[var(--accent-primary-hover)] hover:underline"
          >
            Fechar
          </button>
        </div>
      ) : null}

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)] md:grid md:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[22rem_minmax(0,1fr)]">
        <ConversationListSidebar
          onOpenSaved={() => setSavedDrawerOpen(true)}
          username={profile?.username ?? null}
          totalUnreadCount={totalUnreadCount}
          friends={friends}
          filteredConversations={filteredConversations}
          selectedId={selectedId}
          activeCallConversationId={activeCall?.conversationId ?? null}
          mobileView={mobileView}
          hasSelectedSummary={Boolean(selectedSummary)}
          conversationFilter={conversationFilter}
          inboxFilter={inboxFilter}
          creatingDirect={creatingDirect}
          isOnline={isOnline}
          isConversationMuted={(conversationId) =>
            notifications?.isConversationMuted(conversationId) ?? false
          }
          onConversationFilterChange={setConversationFilter}
          onInboxFilterChange={setInboxFilter}
          onOpenCreateGroup={() => setCreateGroupModalOpen(true)}
          onOpenNewDirect={() => setNewDirectModalOpen(true)}
          onStartDirectConversation={(friendId) =>
            void handleStartDirectConversation(friendId)
          }
          onSelectConversation={(conversationId) => {
            setSelectedId(conversationId);
            setMobileView("thread");
          }}
        />

        <div
          className={`relative flex min-h-0 flex-1 flex-col ${
            mobileView === "list" || !selectedSummary
              ? "hidden md:flex"
              : "flex"
          }`}
          onDragEnter={handleThreadDragEnter}
          onDragOver={(event) => {
            if (hasDraggedFiles(event) && selectedSummary) event.preventDefault();
          }}
          onDragLeave={handleThreadDragLeave}
          onDrop={handleThreadDrop}
        >
          {fileDragActive ? (
            <div
              aria-hidden="true"
              className="codit-fade-in pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--accent-primary)] bg-[var(--bg-canvas)]/85 backdrop-blur-sm"
            >
              <div className="codit-pop text-center">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("chat.drop.title")}
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Imagens e arquivos, até 5 por vez.
                </p>
              </div>
            </div>
          ) : null}
          {!selectedSummary ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3.5 p-8 text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60">
                <OctopyBadge
                  size={52}
                  variant="happy"
                  decorative={false}
                  className="rounded-full"
                />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-[var(--text-primary)]">
                  Suas mensagens no Codit
                </h2>
                <p className="max-w-sm text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
                  Envie mensagens diretas aos seus amigos, crie grupos de até{" "}
                  {MAX_GROUP_MEMBERS} pessoas e faça chamadas de voz com
                  compartilhamento de tela.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNewDirectModalOpen(true)}
                  className="inline-flex min-h-10 items-center justify-center rounded-full bg-[var(--accent-primary)] px-5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
                >
                  Enviar mensagem
                </button>
                <button
                  type="button"
                  onClick={() => setCreateGroupModalOpen(true)}
                  className="inline-flex min-h-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  Criar grupo
                </button>
              </div>
            </div>
          ) : (
            <>
              <MessageThreadPanel
                pendingMessages={outbox.filter(
                  (item) => item.conversationId === selectedId,
                )}
                sendingMessages={inFlightMessages.filter(
                  (item) => item.conversationId === selectedId,
                )}
                onCancelPendingMessage={handleCancelPendingMessage}
                userId={userId}
                selectedSummary={selectedSummary}
                isOnline={isOnline}
                messages={
                  hiddenMessageIds.size > 0
                    ? messages.filter((item) => !hiddenMessageIds.has(item.message.id))
                    : messages
                }
                savedMessageIds={savedMessageIds}
                onToggleSaveMessage={(messageId, saved) =>
                  handleToggleSaveMessage(messageId, saved)
                }
                lastOwnMessageId={lastOwnMessageId}
                loadingMessages={loadingMessages}
                hasMoreMessages={hasMoreMessages}
                loadingOlderMessages={loadingOlderMessages}
                typingLabel={typingLabel}
                searchOpen={searchOpen}
                searchQuery={searchQuery}
                searchingMessages={searchingMessages}
                searchResults={searchResults}
                isConversationMuted={
                  notifications?.isConversationMuted(
                    selectedSummary.conversation.id,
                  ) ?? false
                }
                hasNotifications={Boolean(notifications)}
                activeCallInSelected={activeCallInSelected}
                callError={callError}
                isJoiningCall={isJoiningCall}
                isOutgoingRinging={isOutgoingRinging}
                ringingDeadlineMs={ringingDeadlineMs}
                editingMessageId={editingMessageId}
                editingDraft={editingDraft}
                savingEdit={savingEdit}
                highlightedMessageId={highlightedMessageId}
                openReactionPickerId={openReactionPickerId}
                loadingSharedProjectId={loadingSharedProjectId}
                messagesContainerRef={messagesContainerRef}
                messagesEndRef={messagesEndRef}
                onBackToList={() => setMobileView("list")}
                onToggleSearch={toggleSearch}
                onSearchQueryChange={setSearchQuery}
                onSubmitSearch={(event) => void handleSearchMessages(event)}
                onToggleConversationMute={() =>
                  notifications?.toggleConversationMute(
                    selectedSummary.conversation.id,
                  )
                }
                onJoinVoiceCall={(options) =>
                  void joinVoiceCall(selectedSummary, options)
                }
                onLeaveVoiceCall={leaveVoiceCall}
                onToggleMute={toggleMute}
                onToggleDeafen={toggleDeafen}
                onToggleCamera={toggleCamera}
                onSwitchCamera={switchCamera}
                onToggleScreenShare={toggleScreenShare}
                onRetryMicrophone={retryMicrophone}
                onDismissCallError={clearCallError}
                onOpenMembersModal={() => setMembersModalOpen(true)}
                onOpenReport={setReportTarget}
                onLoadOlderMessages={() => void loadOlderMessages()}
                onScrollToMessage={scrollToMessage}
                onOpenSharedProject={(projectId) =>
                  void handleOpenSharedProject(projectId)
                }
                onEditingDraftChange={setEditingDraft}
                onCancelEdit={() => {
                  setEditingMessageId(null);
                  setEditingDraft("");
                }}
                onSaveEdit={(messageId) =>
                  void handleSaveMessageEdit(messageId)
                }
                onStartEdit={handleStartEditMessage}
                onReplyToMessage={(item) => {
                  setReplyTarget(item);
                  composerRef.current?.focus();
                }}
                onToggleReactionPicker={(messageId) =>
                  setOpenReactionPickerId((cur) =>
                    cur === messageId ? null : messageId,
                  )
                }
                onToggleReaction={(messageId, emoji) =>
                  void handleToggleReaction(messageId, emoji)
                }
                onDeleteMessage={handleDeleteWithUndo}
                onPinMessage={(messageId) => void handlePinMessage(messageId)}
                onForwardMessage={setForwardItem}
              />

              <MessageComposer
                onSlashMessageSent={() =>
                  void loadSelectedMessages(selectedSummary.conversation.id)
                }
                selectedSummary={selectedSummary}
                isOnline={isOnline}
                sendingMessage={sendingMessage}
                messageInput={messageInput}
                showEmojiTray={showEmojiTray}
                codeComposerOpen={codeComposerOpen}
                codeLanguage={codeLanguage}
                codeFilename={codeFilename}
                codeContent={codeContent}
                projectPickerOpen={projectPickerOpen}
                loadingMyProjects={loadingMyProjects}
                myProjects={myProjects}
                voiceRecorderOpen={voiceRecorderOpen}
                uploadingImage={uploadingImage}
                uploadingFile={uploadingFile}
                uploadingAudio={uploadingAudio}
                replyTarget={replyTarget}
                imageInputRef={imageInputRef}
                fileInputRef={fileInputRef}
                composerRef={composerRef}
                onMessageInputChange={handleMessageInputChange}
                onComposerKeyDown={handleComposerKeyDown}
                onComposerPaste={handleComposerPaste}
                onSendMessage={(event) => void handleSendMessage(event)}
                onToggleEmojiTray={() => {
                  setCodeComposerOpen(false);
                  setProjectPickerOpen(false);
                  setShowEmojiTray((prev) => !prev);
                }}
                onInsertEmoji={handleInsertEmoji}
                onToggleCodeComposer={() => {
                  setShowEmojiTray(false);
                  setProjectPickerOpen(false);
                  setCodeComposerOpen((prev) => !prev);
                }}
                onCloseCodeComposer={() => setCodeComposerOpen(false)}
                onCodeLanguageChange={setCodeLanguage}
                onCodeFilenameChange={setCodeFilename}
                onCodeContentChange={setCodeContent}
                onSendCodeMessage={(event) => void handleSendCodeMessage(event)}
                onOpenProjectPicker={() => void handleOpenProjectPicker()}
                onCloseProjectPicker={() => setProjectPickerOpen(false)}
                onShareProject={(proj) => void handleShareProject(proj)}
                onToggleVoiceRecorder={() => {
                  setShowEmojiTray(false);
                  setCodeComposerOpen(false);
                  setProjectPickerOpen(false);
                  setVoiceRecorderOpen((prev) => !prev);
                }}
                onCancelVoiceRecorder={() => setVoiceRecorderOpen(false)}
                onSendVoiceRecording={handleSendVoiceRecording}
                onCancelReply={() => setReplyTarget(null)}
                onImageFileSelected={(file) =>
                  void handleImageFileSelected(file)
                }
                onAttachmentFileSelected={(file) =>
                  void handleAttachmentFileSelected(file)
                }
              />
            </>
          )}
        </div>
      </section>

      <SavedMessagesDrawer
        key={savedDrawerOpen ? "saved-open" : "saved-closed"}
        isOpen={savedDrawerOpen}
        userId={userId}
        conversationTitles={
          new Map(conversations.map((item) => [item.conversation.id, item.displayTitle]))
        }
        onClose={() => setSavedDrawerOpen(false)}
        onOpenMessage={handleOpenSavedMessage}
        onUnsave={(conversationId, messageId) =>
          handleToggleSaveMessage(messageId, false, conversationId)
        }
      />

      <NewDirectModal
        isOpen={newDirectModalOpen}
        friends={friends}
        filteredDirectFriends={filteredDirectFriends}
        newDirectSearch={newDirectSearch}
        creatingDirect={creatingDirect}
        isOnline={isOnline}
        onClose={() => setNewDirectModalOpen(false)}
        onSearchChange={setNewDirectSearch}
        onStartDirectConversation={(friendId) =>
          void handleStartDirectConversation(friendId)
        }
      />

      <CreateGroupModal
        key={createGroupModalOpen ? "open" : "closed"}
        isOpen={createGroupModalOpen}
        friends={friends}
        isSubmitting={creatingGroup}
        error={workspaceError}
        onClose={() => setCreateGroupModalOpen(false)}
        onCreateGroup={handleCreateGroup}
        onOpenFindFriends={() => emitOpenFriendshipsDrawer("find")}
      />

      <ForwardMessageModal
        item={forwardItem}
        conversations={conversations}
        currentConversationId={selectedSummary?.conversation.id ?? null}
        sending={forwarding}
        onForward={(conversationId) =>
          void handleForwardMessage(conversationId)
        }
        onClose={() => setForwardItem(null)}
      />

      {selectedSummary && selectedSummary.conversation.kind === "group" ? (
        <GroupMembersModal
          key={`${selectedSummary.conversation.id}:${membersModalOpen ? "open" : "closed"}`}
          isOpen={membersModalOpen}
          summary={selectedSummary}
          currentUserId={userId}
          friends={friends}
          isOnline={isOnline}
          onClose={() => setMembersModalOpen(false)}
          onRenameGroup={async (nextTitle) => {
            const client = getSupabaseClient();
            if (!client) {
              return;
            }
            await renameGroupConversation(
              userId,
              selectedSummary.conversation.id,
              nextTitle,
              client,
            );
            await refreshWorkspace();
            await loadSelectedMessages(selectedSummary.conversation.id);
          }}
          onAddMembers={async (memberIds) => {
            const client = getSupabaseClient();
            if (!client) {
              return;
            }
            await addGroupMembers(
              userId,
              selectedSummary.conversation.id,
              memberIds,
              client,
            );
            await refreshWorkspace();
            await loadSelectedMessages(selectedSummary.conversation.id);
          }}
          onRemoveMember={async (targetUserId) => {
            const client = getSupabaseClient();
            if (!client) {
              return;
            }
            await leaveOrRemoveGroupMember(
              userId,
              selectedSummary.conversation.id,
              targetUserId,
              client,
            );
            await refreshWorkspace();
            await loadSelectedMessages(selectedSummary.conversation.id);
          }}
          onLeaveGroup={async () => {
            const client = getSupabaseClient();
            if (!client) {
              return;
            }
            await leaveOrRemoveGroupMember(
              userId,
              selectedSummary.conversation.id,
              userId,
              client,
            );
            setMembersModalOpen(false);
            if (
              activeCall?.conversationId === selectedSummary.conversation.id
            ) {
              await leaveVoiceCall();
            }
            setSelectedId(null);
            setMobileView("list");
            await refreshWorkspace();
          }}
        />
      ) : null}

      {viewingSharedProject ? (
        <ProjectViewerModal
          key={viewingSharedProject.project.id}
          item={viewingSharedProject}
          viewerId={userId}
          isOnline={isOnline}
          onClose={() => setViewingSharedProject(null)}
        />
      ) : null}

      {userId && reportTarget ? (
        <ReportBlockModal
          isOpen={Boolean(reportTarget)}
          viewerId={userId}
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          targetLabel={reportTarget.targetLabel}
          blockUserId={reportTarget.blockUserId}
          isOnline={isOnline}
          onClose={() => setReportTarget(null)}
          onBlockedChange={() => {
            void refreshWorkspace();
          }}
        />
      ) : null}
    </main>
  );
}

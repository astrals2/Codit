"use client";

import { resolveAvatarSrc } from "@/modules/profiles/profile-media-service";
import { UserStatusLine } from "@/components/profile/presence-indicators";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import { splitMentions } from "@/components/messaging/workspace/mentions";
import { LinkedText } from "@/components/messaging/linked-text";
import {
  MessageActionIcon,
  MessageActionSheet,
  type MessageAction,
  type MessageActionSheetState,
} from "@/components/messaging/workspace/message-action-sheet";
import {
  ChatWallpaperDialog,
  ChatWallpaperLayer,
} from "@/components/messaging/workspace/chat-wallpaper-dialog";
import {
  resolveChatWallpaper,
  useChatWallpaperStore,
} from "@/modules/messaging/chat-wallpaper";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { useResolvedColorMode } from "@/modules/theme/use-resolved-color-mode";
import { CallStagePanel } from "@/components/messaging/call-stage-panel";
import {
  CallPlusBar,
  CodeTogetherDialog,
  CollabInviteOpenButton,
  StudyInviteLink,
  StudyTogetherDialog,
} from "@/components/messaging/call-plus";
import { ChatAudioAttachment } from "@/components/messaging/chat-audio-attachment";
import { ChatFileAttachment } from "@/components/messaging/chat-file-attachment";
import { ChatImageAttachment } from "@/components/messaging/chat-image-attachment";
import { CodeMessageBlock } from "@/components/messaging/code-message-block";
import { ConversationSearchBar } from "@/components/messaging/workspace/conversation-search-bar";
import {
  OngoingCallBanner,
  useOngoingCall,
} from "@/components/messaging/workspace/ongoing-call";
import {
  formatDateSeparatorLabel,
  formatLastSeenLabel,
  formatShortTime,
  getDayKey,
} from "@/components/messaging/workspace/messages-formatters";
import { SANDBOX_LANGUAGE_LABELS } from "@/components/social/social-labels";
import {
  GroupAvatar,
  groupAvatarMembers,
} from "@/components/social/group-avatar";
import { UserAvatar } from "@/components/social/user-avatar";
import { Button } from "@/components/ui/button";
import { SkeletonList } from "@/components/ui/skeleton";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import type {
  ChatReactionEmoji,
  ModerationTargetType,
} from "@/lib/supabase/database.types";
import {
  buildLessonHelpHref,
  canEditChatMessage,
  CHAT_REACTION_EMOJIS,
  MAX_GROUP_MEMBERS,
  MAX_MESSAGE_LENGTH,
  parseLessonHelpMetadata,
} from "@/modules/messaging/messaging-schemas";
import type {
  ChatMessageItem,
  ConversationSummary,
} from "@/modules/messaging/messaging-service";
import type { VoiceCallSnapshot } from "@/modules/messaging/voice-call-manager";
import type { ChatOutboxItem } from "@/modules/messaging/chat-outbox";

interface MessageThreadPanelProps {
  userId: string;
  selectedSummary: ConversationSummary;
  isOnline: boolean;
  messages: ChatMessageItem[];
  lastOwnMessageId: string | null;
  threadStatus: "loading" | "ready" | "failed";
  onRetryLoad?: () => void;
  hasMoreMessages: boolean;
  loadingOlderMessages: boolean;
  typingLabel: string | null;
  savedMessageIds?: ReadonlySet<string>;
  onToggleSaveMessage?: (messageId: string, saved: boolean) => void;
  searchOpen: boolean;
  searchQuery: string;
  searchingMessages: boolean;
  searchResults: ChatMessageItem[];
  searchFoundNothing?: boolean;
  isConversationMuted: boolean;
  hasNotifications: boolean;
  activeCallInSelected: VoiceCallSnapshot | null;
  callError: string | null;
  isJoiningCall: boolean;
  isOutgoingRinging: boolean;
  ringingDeadlineMs: number | null;
  editingMessageId: string | null;
  editingDraft: string;
  savingEdit: boolean;
  highlightedMessageId: string | null;
  openReactionPickerId: string | null;
  loadingSharedProjectId: string | null;
  messagesContainerRef: Ref<HTMLDivElement>;
  showScrollToEnd?: boolean;
  /** Mensagens que chegaram enquanto a pessoa lia o histórico. */
  unseenCount?: number;
  onScrollToEnd?: () => void;
  onBackToList: () => void;
  onToggleSearch: () => void;
  onSearchQueryChange: (value: string) => void;
  onSubmitSearch: (event: FormEvent<HTMLFormElement>) => void;
  onToggleConversationMute: () => void;
  onJoinVoiceCall: (options?: { withVideo?: boolean }) => void;
  onLeaveVoiceCall: () => Promise<void>;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => Promise<void>;
  onSwitchCamera: () => Promise<void>;
  onToggleScreenShare: () => Promise<void>;
  onRetryMicrophone: () => Promise<void>;
  onDismissCallError: () => void;
  onOpenMembersModal: () => void;
  onOpenReport: (target: {
    targetType: ModerationTargetType;
    targetId: string;
    targetLabel: string;
    blockUserId?: string | undefined;
  }) => void;
  onLoadOlderMessages: () => void;
  onScrollToMessage: (messageId: string) => void;
  onOpenSharedProject: (projectId: string) => void;
  onEditingDraftChange: (value: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: (messageId: string) => void;
  onStartEdit: (item: ChatMessageItem) => void;
  onReplyToMessage: (item: ChatMessageItem) => void;
  onToggleReactionPicker: (messageId: string) => void;
  onToggleReaction: (messageId: string, emoji: ChatReactionEmoji) => void;
  onDeleteMessage: (messageId: string) => void;
  onPinMessage: (messageId: string | null) => void;
  onForwardMessage: (item: ChatMessageItem) => void;
  pendingMessages?: ChatOutboxItem[];
  /** Mensagens já a caminho do servidor (não canceláveis). */
  sendingMessages?: ChatOutboxItem[];
  onCancelPendingMessage?: (clientId: string) => void;
}

/** Tempo segurando a bolha (toque) até abrir as ações, como no WhatsApp. */
const LONG_PRESS_MS = 450;
const LONG_PRESS_SLOP_PX = 10;

/** Mensagem que acabou de chegar (enviada ou recebida agora) entra animada. */
function isFreshMessage(createdAt: string): boolean {
  const created = Date.parse(createdAt);
  return !Number.isNaN(created) && Math.abs(Date.now() - created) < 4_000;
}

export function MessageThreadPanel({
  pendingMessages = [],
  sendingMessages = [],
  onCancelPendingMessage,
  userId,
  selectedSummary,
  isOnline,
  messages,
  lastOwnMessageId,
  threadStatus,
  onRetryLoad,
  hasMoreMessages,
  loadingOlderMessages,
  typingLabel,
  savedMessageIds,
  onToggleSaveMessage,
  searchOpen,
  searchQuery,
  searchingMessages,
  searchResults,
  searchFoundNothing = false,
  isConversationMuted,
  hasNotifications,
  activeCallInSelected,
  callError,
  isJoiningCall,
  isOutgoingRinging,
  ringingDeadlineMs,
  editingMessageId,
  editingDraft,
  savingEdit,
  highlightedMessageId,
  openReactionPickerId,
  loadingSharedProjectId,
  messagesContainerRef,
  showScrollToEnd = false,
  unseenCount = 0,
  onScrollToEnd,
  onBackToList,
  onToggleSearch,
  onSearchQueryChange,
  onSubmitSearch,
  onToggleConversationMute,
  onJoinVoiceCall,
  onLeaveVoiceCall,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
  onRetryMicrophone,
  onDismissCallError,
  onOpenMembersModal,
  onOpenReport,
  onLoadOlderMessages,
  onScrollToMessage,
  onOpenSharedProject,
  onEditingDraftChange,
  onCancelEdit,
  onSaveEdit,
  onStartEdit,
  onReplyToMessage,
  onToggleReactionPicker,
  onToggleReaction,
  onDeleteMessage,
  onPinMessage,
  onForwardMessage,
}: MessageThreadPanelProps) {
  const { t } = useI18n();
  const [actionSheet, setActionSheet] = useState<MessageActionSheetState | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const [wallpaperDialogOpen, setWallpaperDialogOpen] = useState(false);
  const [callPlusDialog, setCallPlusDialog] = useState<"study" | "code" | null>(null);
  const ongoingCall = useOngoingCall(selectedSummary);
  const wallpaperStore = useChatWallpaperStore(userId);
  const colorMode = useResolvedColorMode();
  const wallpaper = resolveChatWallpaper(
    wallpaperStore,
    selectedSummary.conversation.id,
    colorMode,
  );

  // Toque longo na bolha abre as ações; o clique que vem depois é engolido.
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(
    null,
  );
  const longPressFiredRef = useRef(false);

  function cancelLongPress() {
    if (longPressRef.current) {
      window.clearTimeout(longPressRef.current.timer);
      longPressRef.current = null;
    }
  }

  function startLongPress(
    event: ReactPointerEvent<HTMLElement>,
    open: () => void,
  ) {
    if (event.pointerType === "mouse" || event.button !== 0) return;
    cancelLongPress();
    longPressFiredRef.current = false;
    const timer = window.setTimeout(() => {
      longPressRef.current = null;
      longPressFiredRef.current = true;
      navigator.vibrate?.(12);
      open();
    }, LONG_PRESS_MS);
    longPressRef.current = { timer, x: event.clientX, y: event.clientY };
  }

  function moveLongPress(event: ReactPointerEvent<HTMLElement>) {
    const state = longPressRef.current;
    if (
      state &&
      Math.hypot(event.clientX - state.x, event.clientY - state.y) >
        LONG_PRESS_SLOP_PX
    ) {
      cancelLongPress();
    }
  }

  function swallowClickAfterLongPress(event: ReactMouseEvent<HTMLElement>) {
    if (!longPressFiredRef.current) return;
    longPressFiredRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function preventTouchContextMenu(event: ReactMouseEvent<HTMLElement>) {
    const native = event.nativeEvent as globalThis.MouseEvent & {
      pointerType?: string;
    };
    const fromTouch = native.pointerType
      ? native.pointerType !== "mouse"
      : window.matchMedia("(hover: none)").matches;
    if (fromTouch) event.preventDefault();
  }

  useEffect(() => () => cancelLongPress(), []);

  useDialogA11y({
    open: headerMenuOpen,
    containerRef: headerMenuRef,
    onClose: () => setHeaderMenuOpen(false),
  });

  useEffect(() => {
    if (!headerMenuOpen) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) {
        return;
      }
      if (
        headerMenuRef.current?.contains(target) ||
        headerMenuTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setHeaderMenuOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [headerMenuOpen]);

  function handleHeaderMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const container = headerMenuRef.current;
    if (!container) {
      return;
    }
    const items = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ),
    );
    if (items.length === 0) {
      return;
    }
    const currentIndex = items.findIndex(
      (item) => item === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  const mentionUsernames = useMemo(
    () =>
      new Set(
        selectedSummary.members.map((item) =>
          item.profile.username.toLowerCase(),
        ),
      ),
    [selectedSummary.members],
  );

  return (
    <>
      {/* Topbar da conversa */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onBackToList}
            aria-label={t("messageThread.backToConversations")}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] md:hidden"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>

          {selectedSummary.conversation.kind === "group" ? (
            <GroupAvatar
              name={selectedSummary.displayTitle}
              members={groupAvatarMembers(selectedSummary.members, userId)}
              size="sm"
            />
          ) : (
            <UserAvatar
              userId={selectedSummary.directPeer?.id}
              name={
                selectedSummary.directPeer?.full_name ??
                selectedSummary.displayTitle
              }
              username={selectedSummary.directPeer?.username}
              avatarUrl={selectedSummary.directPeer?.avatar_url}
              avatarPath={selectedSummary.directPeer?.avatar_path}
              size="sm"
              className="shrink-0 rounded-full"
            />
          )}

          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold text-[var(--text-primary)] sm:text-base">
              {selectedSummary.displayTitle}
            </h2>
            <p className="truncate text-[11px] text-[var(--text-secondary)]">
              {selectedSummary.conversation.kind === "group"
                ? t("messageThread.countMaxPeopleVoiceVideoAnd", { count: selectedSummary.activeMemberCount, max: MAX_GROUP_MEMBERS })
                : selectedSummary.directPeer
                  ? `@${selectedSummary.directPeer.username} · ${
                      selectedSummary.isDirectFriendActive
                        ? (formatLastSeenLabel(
                            selectedSummary.directPeer.last_seen_at,
                          ) ?? t("messageThread.friendOnCodit"))
                        : t("messageThread.friendshipEnded")
                    }`
                  : t("messageThread.directConversation")}
            </p>
            {selectedSummary.conversation.kind !== "group" &&
            selectedSummary.directPeer ? (
              <UserStatusLine userId={selectedSummary.directPeer.id} showActivity />
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {activeCallInSelected ? (
            <button
              type="button"
              onClick={() => void onLeaveVoiceCall()}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--status-voice)] px-3 py-1.5 text-xs font-semibold text-[var(--status-voice-fg)] hover:opacity-90"
            >
              {t("messageThread.leaveTheCall")}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={
                  isJoiningCall || !selectedSummary.canSendMessages || !isOnline
                }
                onClick={() => onJoinVoiceCall()}
                title={
                  ongoingCall ? t("messageThread.joinTheCall") : t("messageThread.startVoiceCall")
                }
                aria-label={
                  ongoingCall ? t("messageThread.joinTheCall") : t("messageThread.startVoiceCall")
                }
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full bg-[var(--status-voice)] px-2.5 py-1.5 text-xs font-semibold text-[var(--status-voice-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 sm:px-3.5"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                <span className="hidden sm:inline">
                  {isJoiningCall
                    ? t("connect.phone.submitting")
                    : ongoingCall
                      ? t("nav.route.auth")
                      : "Voz"}
                </span>
              </button>

              <button
                type="button"
                disabled={
                  isJoiningCall || !selectedSummary.canSendMessages || !isOnline
                }
                onClick={() => onJoinVoiceCall({ withVideo: true })}
                title={
                  ongoingCall
                    ? t("messageThread.joinTheCallWithVideo")
                    : t("messageThread.startVideoCall")
                }
                aria-label={
                  ongoingCall
                    ? t("messageThread.joinTheCallWithVideo")
                    : t("messageThread.startVideoCall")
                }
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-55 sm:px-3.5"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
                  <rect x="2" y="6" width="14" height="12" rx="2" />
                </svg>
                <span className="hidden sm:inline">{t("globalCallOverlay.video")}</span>
              </button>
            </>
          )}

          <div className="relative">
            <button
              ref={headerMenuTriggerRef}
              type="button"
              onClick={() => setHeaderMenuOpen((prev) => !prev)}
              aria-label={t("messageThread.moreConversationOptions")}
              aria-haspopup="menu"
              aria-expanded={headerMenuOpen}
              aria-controls="codit-thread-header-menu"
              title={t("messageThread.moreConversationOptions")}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border transition-colors ${
                headerMenuOpen
                  ? "border-[var(--accent-primary)] bg-accent-soft text-[var(--accent-primary-hover)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              }`}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="5" r="1.25" fill="currentColor" />
                <circle cx="12" cy="12" r="1.25" fill="currentColor" />
                <circle cx="12" cy="19" r="1.25" fill="currentColor" />
              </svg>
            </button>

            {headerMenuOpen ? (
              <div
                ref={headerMenuRef}
                id="codit-thread-header-menu"
                role="menu"
                aria-label={t("messageThread.conversationOptions")}
                onKeyDown={handleHeaderMenuKeyDown}
                className="absolute right-0 top-full z-30 mt-1.5 w-56 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    onToggleSearch();
                  }}
                  className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    searchOpen
                      ? "bg-accent-soft text-[var(--accent-primary-hover)]"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                  }`}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)]"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <span>
                    {searchOpen ? t("messageThread.closeSearch") : t("messageThread.searchInTheConversation")}
                  </span>
                </button>

                {selectedSummary.directPeer ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setCallPlusDialog("study");
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <span>{t("callPlus.study.open")}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setCallPlusDialog("code");
                      }}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <span>{t("callPlus.code.open")}</span>
                    </button>
                  </>
                ) : null}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setWallpaperDialogOpen(true);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--text-secondary)]"
                  >
                    <rect width="18" height="18" x="3" y="3" rx="2" />
                    <circle cx="9" cy="9" r="2" />
                    <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                  </svg>
                  <span>{t("chat.wallpaper.menuItem")}</span>
                </button>

                {hasNotifications ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      onToggleConversationMute();
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    {isConversationMuted ? (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0 text-[var(--text-secondary)]"
                      >
                        <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
                        <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
                        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                        <line x1="2" x2="22" y1="2" y2="22" />
                      </svg>
                    ) : (
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0 text-[var(--text-secondary)]"
                      >
                        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                      </svg>
                    )}
                    <span>
                      {isConversationMuted
                        ? t("messageThread.turnNotificationsBackOn")
                        : t("messageThread.muteNotifications")}
                    </span>
                  </button>
                ) : null}

                {selectedSummary.conversation.kind === "group" ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      onOpenMembersModal();
                    }}
                    aria-label={t("messageThread.manageGroupMembers")}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="shrink-0 text-[var(--text-secondary)]"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                    <span>
                      {t("groupMembers.members")} ({selectedSummary.activeMemberCount}/
                      {MAX_GROUP_MEMBERS})
                    </span>
                  </button>
                ) : selectedSummary.directPeer ? (
                  <>
                    <Link
                      role="menuitem"
                      href={`/comunidade/perfil?u=${encodeURIComponent(selectedSummary.directPeer.username)}`}
                      onClick={() => setHeaderMenuOpen(false)}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0 text-[var(--text-secondary)]"
                      >
                        <circle cx="12" cy="8" r="4" />
                        <path d="M20 21a8 8 0 0 0-16 0" />
                      </svg>
                      <span>{t("studioPlus.publicPage.viewProfile")}</span>
                    </Link>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        if (!selectedSummary.directPeer) {
                          return;
                        }
                        onOpenReport({
                          targetType: "user",
                          targetId: selectedSummary.directPeer.id,
                          targetLabel: `${selectedSummary.directPeer.full_name} (@${selectedSummary.directPeer.username})`,
                          blockUserId: selectedSummary.directPeer.id,
                        });
                      }}
                      aria-label={t("messageThread.reportOrBlockUser")}
                      className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-semibold text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10"
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                        <path d="M12 8v4" />
                        <path d="M12 16h.01" />
                      </svg>
                      <span>{t("messageThread.moderate")}</span>
                    </button>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {selectedSummary.conversation.pinned_message_id ? (
        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={() =>
              onScrollToMessage(
                selectedSummary.conversation.pinned_message_id ?? "",
              )
            }
            className="min-w-0 flex-1 truncate text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label={t("messageThread.goToThePinnedMessage")}
          >
            <span className="mr-1.5 font-semibold text-[var(--text-primary)]">
              {t("messageThread.pinned")}
            </span>
            {selectedSummary.conversation.pinned_preview ?? t("messageThread.pinnedMessage")}
          </button>
          {selectedSummary.canSendMessages ? (
            <button
              type="button"
              onClick={() => onPinMessage(null)}
              className="shrink-0 font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
            >
              {t("chat.action.unpin")}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Busca textual dentro da conversa */}
      {searchOpen ? (
        <ConversationSearchBar
          searchQuery={searchQuery}
          searchingMessages={searchingMessages}
          searchResults={searchResults}
          searchFoundNothing={searchFoundNothing}
          onOpenResult={onScrollToMessage}
          onSearchQueryChange={onSearchQueryChange}
          onSubmitSearch={onSubmitSearch}
        />
      ) : null}

      {/* Painel de chamada de voz, vídeo e compartilhamento de tela */}
      {activeCallInSelected ? (
        <CallStagePanel
          activeCall={activeCallInSelected}
          currentUserId={userId}
          callError={callError}
          isOutgoingRinging={isOutgoingRinging}
          ringingDeadlineMs={ringingDeadlineMs}
          targetPeer={
            selectedSummary.directPeer
              ? {
                  fullName: selectedSummary.directPeer.full_name,
                  username: selectedSummary.directPeer.username,
                  avatarUrl: resolveAvatarSrc(selectedSummary.directPeer),
                }
              : null
          }
          onToggleMute={onToggleMute}
          onToggleDeafen={onToggleDeafen}
          onToggleCamera={onToggleCamera}
          onSwitchCamera={onSwitchCamera}
          onToggleScreenShare={onToggleScreenShare}
          onRetryMicrophone={onRetryMicrophone}
          onLeaveCall={onLeaveVoiceCall}
          onDismissError={onDismissCallError}
          extras={
            selectedSummary.directPeer && !activeCallInSelected.isGroup ? (
              <CallPlusBar
                conversationId={selectedSummary.conversation.id}
                userId={userId}
                peer={{
                  id: selectedSummary.directPeer.id,
                  name: selectedSummary.directPeer.full_name,
                }}
                participants={activeCallInSelected.participants}
              />
            ) : null
          }
        />
      ) : ongoingCall ? (
        <OngoingCallBanner
          call={ongoingCall}
          disabled={!selectedSummary.canSendMessages || !isOnline}
          isJoining={isJoiningCall}
          onJoin={() => onJoinVoiceCall()}
        />
      ) : null}

      {callPlusDialog === "study" && selectedSummary.directPeer ? (
        <StudyTogetherDialog
          conversationId={selectedSummary.conversation.id}
          peerName={selectedSummary.directPeer.full_name}
          onClose={() => setCallPlusDialog(null)}
        />
      ) : null}
      {callPlusDialog === "code" && selectedSummary.directPeer ? (
        <CodeTogetherDialog
          userId={userId}
          peerId={selectedSummary.directPeer.id}
          peerName={selectedSummary.directPeer.full_name}
          conversationId={selectedSummary.conversation.id}
          onClose={() => setCallPlusDialog(null)}
        />
      ) : null}

      {/* Histórico de mensagens, sobre o plano de fundo escolhido */}
      <div
        className="codit-chat-thread relative flex min-h-0 flex-1 flex-col"
        data-wallpaper={wallpaper ? "on" : undefined}
      >
      <ChatWallpaperLayer wallpaper={wallpaper} />
      <div
        ref={messagesContainerRef}
        onScroll={(event) => {
          const target = event.currentTarget;
          if (
            target.scrollTop <= 80 &&
            hasMoreMessages &&
            !loadingOlderMessages
          ) {
            onLoadOlderMessages();
          }
        }}
        className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5"
      >
      <div className="space-y-1.5">
        {/* Cartão de introdução no topo da conversa */}
        <div className="codit-chat-float-card mb-6 flex flex-col items-center space-y-2 border-b border-[var(--border-subtle)]/50 pb-5 text-center">
          {selectedSummary.conversation.kind === "group" ? (
            <>
              <GroupAvatar
                name={selectedSummary.displayTitle}
                members={groupAvatarMembers(selectedSummary.members, userId)}
                size="lg"
              />
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">
                  {selectedSummary.displayTitle}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("messageThread.coditGroup")} · {selectedSummary.activeMemberCount} de{" "}
                  {MAX_GROUP_MEMBERS} {t("messageThread.peopleVoiceAndScreenSharing")}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenMembersModal}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                {t("messageThread.seeParticipants")}
              </button>
            </>
          ) : (
            <>
              <UserAvatar
                userId={selectedSummary.directPeer?.id}
                name={
                  selectedSummary.directPeer?.full_name ??
                  selectedSummary.displayTitle
                }
                username={selectedSummary.directPeer?.username}
                avatarUrl={selectedSummary.directPeer?.avatar_url}
                avatarPath={selectedSummary.directPeer?.avatar_path}
                size="lg"
                className="rounded-full"
              />
              <div>
                <p className="text-base font-bold text-[var(--text-primary)]">
                  {selectedSummary.displayTitle}
                </p>
                {selectedSummary.directPeer ? (
                  <p className="font-mono text-xs text-[var(--accent-primary-hover)]">
                    @{selectedSummary.directPeer.username} · Codit
                  </p>
                ) : null}
              </div>
              {selectedSummary.directPeer ? (
                <Link
                  href={`/comunidade/perfil?u=${encodeURIComponent(selectedSummary.directPeer.username)}`}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  {t("studioPlus.publicPage.viewProfile")}
                </Link>
              ) : null}
            </>
          )}
        </div>

        {hasMoreMessages ? (
          <div className="flex justify-center pb-3">
            <button
              type="button"
              disabled={loadingOlderMessages || !isOnline}
              onClick={onLoadOlderMessages}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
            >
              {loadingOlderMessages
                ? t("messageThread.loadingEarlierMessages")
                : t("messageThread.loadEarlierMessages")}
            </button>
          </div>
        ) : null}

        {threadStatus === "loading" && messages.length === 0 ? (
          <SkeletonList
            count={3}
            compact
            label={t("messageThread.loadingMessages")}
            className="py-4"
          />
        ) : threadStatus === "failed" && messages.length === 0 ? (
          <div className="codit-chat-float flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-xs text-[var(--text-secondary)]">
              {t("chat.thread.loadFailed")}
            </p>
            <Button size="sm" variant="secondary" onClick={onRetryLoad}>
              {t("common.retry")}
            </Button>
          </div>
        ) : messages.length === 0 && sendingMessages.length + pendingMessages.length === 0 ? (
          <div className="flex justify-center py-6">
            <span className="codit-chat-float text-center text-xs text-[var(--text-secondary)]">
              {t("messageThread.sayHiOrStartAVoice")}
            </span>
          </div>
        ) : (
          messages.map((item, index) => {
            const { message, sender, reactions, replyTo } = item;
            const prev = messages[index - 1]?.message;
            const next = messages[index + 1]?.message;
            const showDateDivider =
              !prev ||
              getDayKey(prev.created_at) !== getDayKey(message.created_at);

            if (message.message_type === "system") {
              return (
                <div key={message.id} className="space-y-2 py-1">
                  {showDateDivider ? (
                    <div className="flex justify-center py-2">
                      <span className="codit-chat-float rounded-full bg-[var(--bg-elevated)]/75 px-3 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        {formatDateSeparatorLabel(message.created_at)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-center">
                    {message.metadata_json?.study_session_id && message.metadata_json.lesson_slug ? (
                      <StudyInviteLink
                        sessionId={message.metadata_json.study_session_id}
                        lessonSlug={message.metadata_json.lesson_slug}
                        lessonTitle={message.metadata_json.lesson_title}
                      />
                    ) : (
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] text-[var(--text-secondary)]">
                        {message.content}
                      </span>
                    )}
                  </div>
                </div>
              );
            }

            const isOwn = message.sender_id === userId;
            const meta = message.metadata_json;
            const msgCreatedMs = Date.parse(message.created_at);
            const isDirectConversation =
              selectedSummary.conversation.kind === "direct";
            const directPeerMember = isDirectConversation
              ? selectedSummary.members.find(
                  (entry) => entry.member.user_id !== userId,
                )
              : null;
            const directPeerAllowsReceipt =
              directPeerMember?.profile.send_read_receipts !== false;
            const showDirectReadReceipt =
              isOwn &&
              isDirectConversation &&
              message.id === lastOwnMessageId &&
              directPeerAllowsReceipt &&
              Boolean(directPeerMember) &&
              !Number.isNaN(msgCreatedMs) &&
              Date.parse(directPeerMember!.member.last_read_at) >= msgCreatedMs;
            const isEditable =
              selectedSummary.canSendMessages &&
              canEditChatMessage(message, userId);
            const isEditing = editingMessageId === message.id;
            const isHighlighted = highlightedMessageId === message.id;

            const reactionCounts = new Map<
              ChatReactionEmoji,
              { count: number; byMe: boolean }
            >();
            for (const reaction of reactions ?? []) {
              const prevCount = reactionCounts.get(reaction.emoji) ?? {
                count: 0,
                byMe: false,
              };
              reactionCounts.set(reaction.emoji, {
                count: prevCount.count + 1,
                byMe: prevCount.byMe || reaction.user_id === userId,
              });
            }

            const canWrite = selectedSummary.canSendMessages;
            const isPinned =
              selectedSummary.conversation.pinned_message_id === message.id;
            const isSaved = savedMessageIds?.has(message.id) ?? false;
            const isCopyable =
              message.message_type === "text" || message.message_type === "code";
            const actions: MessageAction[] = [
              ...(canWrite
                ? [
                    { key: "reply", label: t("chat.action.reply"), run: () => onReplyToMessage(item) },
                    { key: "react", label: t("chat.action.react"), run: () => onToggleReactionPicker(message.id) },
                  ]
                : []),
              ...(isCopyable
                ? [
                    {
                      key: "copy",
                      label: t("chat.action.copy"),
                      run: () => {
                        void navigator.clipboard
                          ?.writeText(message.content)
                          .catch(() => undefined);
                      },
                    },
                  ]
                : []),
              ...(canWrite
                ? [
                    {
                      key: "pin",
                      label: isPinned ? t("chat.action.unpin") : t("chat.action.pin"),
                      pressed: isPinned,
                      run: () => onPinMessage(isPinned ? null : message.id),
                    },
                  ]
                : []),
              ...(canWrite && onToggleSaveMessage
                ? [
                    {
                      key: "save",
                      label: isSaved ? t("chat.action.saved") : t("chat.action.save"),
                      pressed: isSaved,
                      run: () => onToggleSaveMessage(message.id, !isSaved),
                    },
                  ]
                : []),
              ...(canWrite && isCopyable
                ? [{ key: "forward", label: t("chat.action.forward"), run: () => onForwardMessage(item) }]
                : []),
              ...(isEditable
                ? [{ key: "edit", label: t("chat.action.edit"), run: () => onStartEdit(item) }]
                : []),
              isOwn
                ? {
                    key: "delete",
                    label: t("chat.action.delete"),
                    danger: true,
                    run: () => onDeleteMessage(message.id),
                  }
                : {
                    key: "report",
                    label: t("chat.action.report"),
                    danger: true,
                    run: () =>
                      onOpenReport({
                        targetType: "message",
                        targetId: message.id,
                        targetLabel: t("messageThread.messageFromName", { name: sender?.full_name ?? "Participante" }),
                        blockUserId: message.sender_id,
                      }),
                  },
            ];
            const openActionSheet = () =>
              setActionSheet({
                title: sender?.full_name ?? t("chat.action.messageFallback"),
                preview: isCopyable ? message.content : "",
                actions,
                reactions: canWrite
                  ? {
                      emojis: CHAT_REACTION_EMOJIS,
                      active: new Set(
                        Array.from(reactionCounts.entries())
                          .filter(([, info]) => info.byMe)
                          .map(([emoji]) => emoji),
                      ),
                      onPick: (emoji) =>
                        onToggleReaction(message.id, emoji as ChatReactionEmoji),
                    }
                  : undefined,
              });

            const prevSameSender =
              Boolean(prev) &&
              prev?.message_type === "text" &&
              message.message_type === "text" &&
              prev?.sender_id === message.sender_id &&
              !showDateDivider &&
              Math.abs(
                Date.parse(message.created_at) - Date.parse(prev.created_at),
              ) < 180_000;

            const nextSameSender =
              Boolean(next) &&
              next?.message_type === "text" &&
              message.message_type === "text" &&
              next?.sender_id === message.sender_id &&
              getDayKey(next.created_at) === getDayKey(message.created_at) &&
              Math.abs(
                Date.parse(next.created_at) - Date.parse(message.created_at),
              ) < 180_000;

            const bubbleRadius = isOwn
              ? `${prevSameSender ? "rounded-tr-md" : "rounded-tr-2xl"} ${
                  nextSameSender ? "rounded-br-md" : "rounded-br-2xl"
                } rounded-l-2xl`
              : `${prevSameSender ? "rounded-tl-md" : "rounded-tl-2xl"} ${
                  nextSameSender ? "rounded-bl-md" : "rounded-bl-2xl"
                } rounded-r-2xl`;

            return (
              <div
                key={message.id}
                data-message-id={message.id}
                className={`space-y-1 rounded-xl transition-colors ${
                  isHighlighted ? "bg-accent-soft/60 ring-1 ring-[var(--accent-primary)]" : ""
                } ${isFreshMessage(message.created_at) ? "codit-enter" : ""}`}
              >
                {showDateDivider ? (
                  <div className="flex justify-center py-2.5">
                    <span className="codit-chat-float rounded-full bg-[var(--bg-elevated)]/75 px-3 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                      {formatDateSeparatorLabel(message.created_at)}
                    </span>
                  </div>
                ) : null}

                <div
                  className={`group flex items-end gap-2 ${
                    isOwn ? "justify-end" : "justify-start"
                  } ${prevSameSender ? "mt-0.5" : "mt-2.5"}`}
                >
                  {!isOwn ? (
                    <div className="w-7 shrink-0">
                      {!nextSameSender ? (
                        <UserAvatar
                          userId={sender?.id}
                          name={sender?.full_name ?? "Amigo"}
                          username={sender?.username}
                          avatarUrl={sender?.avatar_url}
                          avatarPath={sender?.avatar_path}
                          size="sm"
                          className="h-7 w-7 rounded-full"
                        />
                      ) : null}
                    </div>
                  ) : null}

                  <div
                    onPointerDown={
                      isEditing
                        ? undefined
                        : (event) => startLongPress(event, openActionSheet)
                    }
                    onPointerMove={moveLongPress}
                    onPointerUp={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onClickCapture={swallowClickAfterLongPress}
                    onContextMenu={isEditing ? undefined : preventTouchContextMenu}
                    className={`relative flex max-w-[82%] flex-col space-y-1 [-webkit-touch-callout:none] sm:max-w-[68%] [@media(hover:none)]:select-none ${
                      isOwn ? "items-end" : "items-start"
                    }`}
                  >
                    {/* Mouse: ações aparecem ao passar o mouse. Toque: segurar a bolha. */}
                    {!isEditing ? (
                      <div
                        role="toolbar"
                        aria-label={t("chat.action.more")}
                        className={`pointer-events-none absolute top-0 z-10 flex items-center gap-0.5 whitespace-nowrap rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 opacity-0 shadow-[0_6px_16px_-8px_rgb(0_0_0/0.5)] transition-opacity duration-150 focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 [@media(hover:none)]:hidden ${
                          isOwn ? "right-full mr-1.5" : "left-full ml-1.5"
                        }`}
                      >
                        {actions.map((action) => (
                          <button
                            key={action.key}
                            type="button"
                            title={action.label}
                            aria-label={action.label}
                            aria-pressed={action.pressed}
                            onClick={action.run}
                            style={
                              action.pressed
                                ? ({ "--codit-icon-fill": "currentColor" } as React.CSSProperties)
                                : undefined
                            }
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-elevated)] ${
                              action.danger
                                ? "text-[var(--text-secondary)] hover:text-[var(--status-error)]"
                                : action.pressed
                                  ? "text-[var(--accent-primary-hover)]"
                                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <MessageActionIcon actionKey={action.key} size={15} />
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={openActionSheet}
                      className="sr-only [@media(hover:hover)]:hidden"
                    >
                      {t("chat.action.more")}
                    </button>

                    {!isOwn &&
                    !prevSameSender &&
                    selectedSummary.conversation.kind === "group" ? (
                      <p className="codit-chat-float px-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                        {sender?.full_name ?? t("discussion.anonymous")}{" "}
                        {sender?.username ? (
                          <span className="font-mono opacity-80">
                            @{sender.username}
                          </span>
                        ) : null}
                      </p>
                    ) : null}

                    {replyTo ? (
                      <button
                        type="button"
                        disabled={replyTo.isDeleted}
                        onClick={() => {
                          if (!replyTo.isDeleted) {
                            onScrollToMessage(replyTo.id);
                          }
                        }}
                        className={`w-full max-w-full rounded-lg border-l-2 border-[var(--accent-primary)] bg-[var(--bg-elevated)]/80 px-2.5 py-1 text-left text-[11px] transition-colors ${
                          replyTo.isDeleted
                            ? "cursor-default opacity-75"
                            : "hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <p className="truncate font-semibold text-[var(--accent-primary-hover)]">
                          {replyTo.isDeleted
                            ? t("messageThread.originalMessage")
                            : (replyTo.senderName ?? t("discussion.anonymous"))}
                        </p>
                        <p className="truncate text-[var(--text-secondary)]">
                          {replyTo.isDeleted
                            ? t("messageThread.messageRemoved")
                            : replyTo.content}
                        </p>
                      </button>
                    ) : null}

                    {message.message_type === "code" ? (
                      <>
                        {(() => {
                          const help = parseLessonHelpMetadata(meta);
                          if (!help) return null;
                          const who = isOwn
                            ? null
                            : (sender?.full_name || (sender?.username ? `@${sender.username}` : null)) ??
                              t("chatPlus.help.someone");
                          return (
                            <div className="mb-1 space-y-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs">
                              <p className="font-semibold text-[var(--text-primary)]">
                                {t("chatPlus.help.cardTitle", { lesson: help.lessonTitle })}
                              </p>
                              {help.passed !== undefined && help.total !== undefined ? (
                                <p className="text-[var(--text-secondary)]">
                                  {t("chatPlus.help.cardTests", {
                                    passed: String(help.passed),
                                    total: String(help.total),
                                  })}
                                </p>
                              ) : null}
                              <Link
                                href={buildLessonHelpHref(help.lessonSlug, isOwn ? null : message.id)}
                                className="inline-flex min-h-11 items-center font-medium text-[var(--accent-primary)] underline-offset-2 hover:underline sm:min-h-8"
                              >
                                {who
                                  ? t("chatPlus.help.openWith", { name: who })
                                  : t("chatPlus.help.openOwn")}
                              </Link>
                            </div>
                          );
                        })()}
                        <CodeMessageBlock
                          code={message.content}
                          language={meta?.language ?? "javascript"}
                          filename={meta?.filename}
                          compact
                          userId={userId}
                        />
                      </>
                    ) : message.message_type === "image" ? (
                      <div
                        className={`p-2 ${bubbleRadius} ${
                          isOwn
                            ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                            : "codit-chat-bubble-in bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        }`}
                      >
                        <ChatImageAttachment
                          storagePath={meta?.storage_path}
                          caption={message.content}
                        />
                      </div>
                    ) : message.message_type === "file" ? (
                      <div
                        className={`p-2 ${bubbleRadius} ${
                          isOwn
                            ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                            : "codit-chat-bubble-in bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        }`}
                      >
                        <ChatFileAttachment
                          storagePath={meta?.storage_path}
                          filename={meta?.filename ?? message.content}
                          fileSize={meta?.file_size}
                          isOwn={isOwn}
                        />
                      </div>
                    ) : message.message_type === "audio" ? (
                      <div
                        className={`p-2 ${bubbleRadius} ${
                          isOwn
                            ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                            : "codit-chat-bubble-in bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        }`}
                      >
                        <ChatAudioAttachment
                          storagePath={meta?.storage_path}
                          durationMs={meta?.duration_ms}
                          waveform={meta?.waveform}
                          isOwn={isOwn}
                        />
                      </div>
                    ) : message.message_type === "project_share" ? (
                      <div className="w-full">
                      <button
                        type="button"
                        onClick={() => {
                          if (meta?.project_id) {
                            onOpenSharedProject(meta.project_id);
                          }
                        }}
                        disabled={
                          !meta?.project_id ||
                          loadingSharedProjectId === meta?.project_id
                        }
                        className="w-full min-w-[230px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-left transition-colors hover:border-[var(--accent-primary)] disabled:opacity-65"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                            {meta?.project_language
                              ? (SANDBOX_LANGUAGE_LABELS[
                                  meta.project_language
                                ] ?? meta.project_language)
                              : t("messageThread.miniProject")}
                          </span>
                          <span className="text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                            {loadingSharedProjectId === meta?.project_id
                              ? t("callPlus.code.opening")
                              : t("messageThread.openPreview")}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                          {meta?.project_title ?? t("messageThread.sandboxMiniProject")}
                        </p>
                        {meta?.project_description ? (
                          <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                            {meta.project_description}
                          </p>
                        ) : null}
                        {message.content ? (
                          <p className="mt-1.5 text-xs text-[var(--text-primary)]/85">
                            {message.content}
                          </p>
                        ) : null}
                        {meta?.collab_invite ? (
                          <span className="mt-1.5 inline-block rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                            {t("callPlus.code.badge")}
                          </span>
                        ) : null}
                      </button>
                      {meta?.collab_invite && meta.project_id ? (
                        <CollabInviteOpenButton
                          projectId={meta.project_id}
                          ownerId={message.sender_id}
                          viewerId={userId}
                        />
                      ) : null}
                      </div>
                    ) : isEditing ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          onSaveEdit(message.id);
                        }}
                        className="w-full min-w-[220px] space-y-1.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--bg-surface)] p-2.5"
                      >
                        <textarea
                          rows={2}
                          maxLength={MAX_MESSAGE_LENGTH}
                          value={editingDraft}
                          onChange={(event) =>
                            onEditingDraftChange(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              onCancelEdit();
                            } else if (
                              event.key === "Enter" &&
                              !event.shiftKey
                            ) {
                              event.preventDefault();
                              onSaveEdit(message.id);
                            }
                          }}
                          aria-label={t("messageThread.editMessageText")}
                          className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={onCancelEdit}
                            className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            {t("common.cancel")}
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit || !editingDraft.trim()}
                            className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] disabled:opacity-50"
                          >
                            {savingEdit ? t("common.saving") : t("chat.action.save")}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div
                        className={`px-3.5 py-2 ${bubbleRadius} ${
                          isOwn
                            ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                            : "codit-chat-bubble-in bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {splitMentions(message.content, mentionUsernames).map(
                            (segment, segmentIndex) =>
                              segment.isMention ? (
                                <strong
                                  key={segmentIndex}
                                  className="font-semibold underline decoration-current/40 decoration-2 underline-offset-2"
                                >
                                  {segment.text}
                                </strong>
                              ) : (
                                <LinkedText key={segmentIndex} text={segment.text} />
                              ),
                          )}
                        </p>
                      </div>
                    )}

                    {/* Reações existentes */}
                    {reactionCounts.size > 0 ? (
                      <div className="flex flex-wrap items-center gap-1 px-1">
                        {Array.from(reactionCounts.entries()).map(
                          ([emoji, info]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() =>
                                onToggleReaction(message.id, emoji)
                              }
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                                info.byMe
                                  ? "border-[var(--accent-primary)] bg-accent-soft text-[var(--accent-primary-hover)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                              }`}
                            >
                              <span>{emoji}</span>
                              <span className="font-semibold">
                                {info.count}
                              </span>
                            </button>
                          ),
                        )}
                      </div>
                    ) : null}

                    {/* Seletor rápido de reações */}
                    {openReactionPickerId === message.id ? (
                      <div className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 ">
                        {CHAT_REACTION_EMOJIS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => onToggleReaction(message.id, emoji)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm transition-transform hover:scale-115 hover:bg-[var(--bg-elevated)]"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <div
                      className={`codit-chat-float flex flex-wrap items-center gap-2 px-1.5 text-[11px] text-[var(--text-secondary)] [@media(pointer:coarse)]:text-xs ${
                        nextSameSender && !showDirectReadReceipt
                          ? "opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                          : ""
                      }`}
                    >
                      <span>{formatShortTime(message.created_at)}</span>
                      {message.edited_at ? (
                        <span className="italic">{t("chat.meta.edited")}</span>
                      ) : null}
                      {showDirectReadReceipt ? (
                        <span className="font-medium text-[var(--accent-primary-hover)]">
                          {t("chat.meta.seen")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {sendingMessages.map((item) => (
          <div key={item.clientId} className="flex items-end justify-end gap-2">
            <div className="max-w-[82%] space-y-1 sm:max-w-[68%]">
              <div className="rounded-2xl rounded-br-md bg-[var(--accent-primary)] px-3.5 py-2 text-[var(--accent-primary-fg)]">
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                  <LinkedText text={item.content} />
                </p>
              </div>
              <div className="codit-chat-float ml-auto flex w-fit items-center justify-end px-1 text-[var(--text-secondary)]">
                <span role="status" aria-label={t("chat.outbox.sending")}>
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </span>
              </div>
            </div>
          </div>
        ))}

        {pendingMessages.map((item) => (
          <div key={item.clientId} className="flex items-end justify-end gap-2">
            <div className="max-w-[82%] space-y-1 sm:max-w-[68%]">
              <div className="rounded-2xl rounded-br-md border border-dashed border-[var(--accent-primary)] bg-accent-soft px-3.5 py-2 text-[var(--text-primary)]">
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                  <LinkedText text={item.content} />
                </p>
              </div>
              <div className="codit-chat-float ml-auto flex w-fit items-center justify-end gap-2 px-1 text-[11px] text-[var(--text-secondary)]">
                <span role="status">
                  {isOnline ? t("chat.outbox.sending") : t("chat.outbox.queued")}
                </span>
                <button
                  type="button"
                  onClick={() => onCancelPendingMessage?.(item.clientId)}
                  className="font-medium hover:text-[var(--status-error)] hover:underline"
                >
                  {t("chat.outbox.cancel")}
                </button>
              </div>
            </div>
          </div>
        ))}

        {typingLabel ? (
          <div className="codit-enter flex items-center gap-2 pl-9 pt-1">
            <span className="inline-flex items-center gap-2 rounded-lg bg-[var(--bg-elevated)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <span aria-hidden="true" className="inline-flex items-center gap-0.5">
                <span className="codit-typing-dot h-1.5 w-1.5 rounded-full bg-current" />
                <span className="codit-typing-dot h-1.5 w-1.5 rounded-full bg-current" />
                <span className="codit-typing-dot h-1.5 w-1.5 rounded-full bg-current" />
              </span>
              <span>{typingLabel}</span>
            </span>
          </div>
        ) : null}
      </div>
      </div>
      {showScrollToEnd ? (
        <button
          type="button"
          onClick={onScrollToEnd}
          aria-label={unseenCount > 0 ? undefined : t("chat.scroll.toEnd")}
          className="codit-enter absolute bottom-3 right-3 z-10 inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] shadow-lg transition-colors hover:border-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] sm:right-5"
        >
          {unseenCount > 0 ? (
            <span role="status">
              {unseenCount === 1
                ? t("chat.scroll.newOne")
                : t("chat.scroll.newMany", { count: unseenCount })}
            </span>
          ) : null}
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      ) : null}
      </div>
      <MessageActionSheet state={actionSheet} onClose={() => setActionSheet(null)} />
      {wallpaperDialogOpen ? (
        <ChatWallpaperDialog
          userId={userId}
          conversationId={selectedSummary.conversation.id}
          conversationTitle={selectedSummary.displayTitle}
          onClose={() => setWallpaperDialogOpen(false)}
        />
      ) : null}
    </>
  );
}

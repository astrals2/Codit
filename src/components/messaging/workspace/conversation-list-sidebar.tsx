"use client";

import { PresenceDot } from "@/components/profile/presence-indicators";
import { ConversationListItem } from "@/components/messaging/workspace/conversation-list-item";
import { BackgroundAlertsInvite } from "@/components/notifications/background-alerts-invite";
import { UserAvatar } from "@/components/social/user-avatar";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { emitOpenFriendshipsDrawer } from "@/lib/social-events";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { MAX_GROUP_MEMBERS } from "@/modules/messaging/messaging-schemas";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import type { FriendshipListItem } from "@/modules/social/social-service";
import {
  getFirstName,
  type InboxFilter,
} from "@/components/messaging/workspace/messages-formatters";

interface ConversationListSidebarProps {
  username: string | null;
  totalUnreadCount: number;
  friends: FriendshipListItem[];
  filteredConversations: ConversationSummary[];
  selectedId: string | null;
  activeCallConversationId: string | null;
  mobileView: "list" | "thread";
  hasSelectedSummary: boolean;
  conversationFilter: string;
  inboxFilter: InboxFilter;
  creatingDirect: boolean;
  isOnline: boolean;
  isConversationMuted: (conversationId: string) => boolean;
  onConversationFilterChange: (value: string) => void;
  onInboxFilterChange: (filter: InboxFilter) => void;
  onOpenCreateGroup: () => void;
  onOpenNewDirect: () => void;
  onOpenSaved?: () => void;
  onStartDirectConversation: (friendId: string) => void;
  onSelectConversation: (conversationId: string) => void;
}

export function ConversationListSidebar({
  username,
  totalUnreadCount,
  friends,
  filteredConversations,
  selectedId,
  activeCallConversationId,
  mobileView,
  hasSelectedSummary,
  conversationFilter,
  inboxFilter,
  creatingDirect,
  isOnline,
  isConversationMuted,
  onConversationFilterChange,
  onInboxFilterChange,
  onOpenCreateGroup,
  onOpenNewDirect,
  onOpenSaved,
  onStartDirectConversation,
  onSelectConversation,
}: ConversationListSidebarProps) {
  const { t } = useI18n();
  return (
    <aside
      className={`flex min-h-0 flex-1 flex-col border-[var(--border-subtle)] md:border-r ${
        mobileView === "thread" && hasSelectedSummary
          ? "hidden md:flex"
          : "flex"
      }`}
    >
      {/* Topo do Inbox */}
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-base font-extrabold tracking-tight text-[var(--text-primary)] sm:text-lg">
            {username ? `@${username}` : t("nav.messages")}
          </h1>
          {totalUnreadCount > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1.5 text-[11px] font-bold text-[var(--accent-primary-fg)]">
              {totalUnreadCount > 99 ? "99+" : totalUnreadCount}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenSaved ? (
            <button
              type="button"
              onClick={onOpenSaved}
              title={t("chat.saved.title")}
              aria-label={t("chat.saved.title")}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary-hover)]"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => emitOpenFriendshipsDrawer("friends")}
            title={t("chat.sidebar.manageFriends")}
            className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-2.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            {/* Tela estreita: ícone + número, para o @usuário não sumir. */}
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
              className="min-[420px]:hidden"
            >
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span className="sr-only min-[420px]:not-sr-only">
              {t("chat.sidebar.friends")}
            </span>{" "}
            <span className="codit-num">
              {friends.length}
            </span>
          </button>
          <button
            type="button"
            onClick={onOpenCreateGroup}
            title={t("conversationListSidebar.createGroupUpToMaxPeople", { max: MAX_GROUP_MEMBERS })}
            aria-label={t("messages.createGroup")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary-hover)]"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <line x1="19" x2="19" y1="8" y2="14" />
              <line x1="22" x2="16" y1="11" y2="11" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onOpenNewDirect}
            title={t("conversationListSidebar.newConversationWithAFriend")}
            aria-label={t("conversationListSidebar.newConversation")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Busca estilo pill */}
      <div className="px-4 py-1.5">
        <div className="relative flex items-center">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 text-[var(--text-secondary)]"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={conversationFilter}
            onChange={(event) => onConversationFilterChange(event.target.value)}
            placeholder={t("conversationListSidebar.searchConversationsOrFriends")}
            aria-label={t("conversationListSidebar.searchConversations")}
            className="min-h-9 w-full rounded-full border border-[var(--border-subtle)]/80 bg-[var(--bg-elevated)]/65 py-1.5 pl-9 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-canvas)] focus:outline-none"
          />
        </div>
      </div>

      {/* Faixa horizontal: iniciar conversa em 1 toque */}
      <div className="border-b border-[var(--border-subtle)]/70 px-4 py-2.5">
        {friends.length === 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-elevated)]/60 px-3 py-2">
            <p className="text-[11px] text-[var(--text-secondary)]">
              {t("conversationListSidebar.addFriendsBy")} <code className="font-mono">@</code> {t("conversationListSidebar.toChatHere")}
            </p>
            <button
              type="button"
              onClick={() => emitOpenFriendshipsDrawer("find")}
              className="shrink-0 rounded-full bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
            >
              {t("nav.search")}
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-3 overflow-x-auto pb-0.5 codit-no-scrollbar">
            <button
              type="button"
              onClick={onOpenCreateGroup}
              className="flex w-14 shrink-0 flex-col items-center gap-1 text-center"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed border-[var(--accent-primary)]/60 bg-accent-soft/50 text-sm font-bold text-[var(--accent-primary-hover)] transition-transform hover:scale-105">
                +G
              </span>
              <span className="w-full truncate text-[11px] font-medium text-[var(--text-secondary)]">
                {t("notificationsBell.group")}
              </span>
            </button>

            {friends.map(({ profile: friend }) => (
              <button
                key={friend.id}
                type="button"
                disabled={creatingDirect || !isOnline}
                onClick={() => onStartDirectConversation(friend.id)}
                className="flex w-14 shrink-0 flex-col items-center gap-1 text-center disabled:opacity-60"
              >
                <span className="relative block h-14 w-14 shrink-0 rounded-full border-2 border-[var(--accent-primary)]/50 p-0.5 transition-transform hover:scale-105">
                  <UserAvatar
                    name={friend.full_name}
                    username={friend.username}
                    avatarUrl={friend.avatar_url}
                    avatarPath={friend.avatar_path}
                    size="md"
                    className="h-full! w-full! rounded-full! border-0!"
                  />
                  <span className="absolute bottom-0 right-0 leading-none">
                    <PresenceDot userId={friend.id} size={12} />
                  </span>
                </span>
                <span className="w-full truncate text-[11px] font-medium text-[var(--text-primary)]">
                  {getFirstName(friend.full_name, friend.username)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Abas de filtro (Tudo / Não lidas / Grupos) */}
      <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)]/60 px-4 py-2">
        {(
          [
            { id: "all", label: t("conversationListSidebar.all") },
            {
              id: "unread",
              label:
                totalUnreadCount > 0
                  ? t("conversationListSidebar.unreadCount", { count: totalUnreadCount })
                  : t("notificationsBell.unread"),
            },
            { id: "groups", label: t("conversationListSidebar.groups") },
          ] as const
        ).map((tab) => {
          const active = inboxFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onInboxFilterChange(tab.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                  : "bg-[var(--bg-elevated)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Lista de conversas */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <BackgroundAlertsInvite />
        {filteredConversations.length === 0 ? (
          <div className="m-2">
            <EmptyStateCard
              compact
              title={
                inboxFilter === "unread"
                  ? t("conversationListSidebar.noUnreadMessages")
                  : inboxFilter === "groups"
                    ? t("conversationListSidebar.youAreNotInAnyGroup")
                    : t("conversationListSidebar.yourInboxIsEmpty")
              }
              description={t("conversationListSidebar.tapAFriendAboveOrCreate", { max: MAX_GROUP_MEMBERS })}
              action={{
                label: t("conversationListSidebar.newMessage"),
                onClick: onOpenNewDirect,
              }}
            />
          </div>
        ) : (
          <ul className="space-y-1.5">
            {filteredConversations.map((item) => (
              <li key={item.conversation.id}>
                <ConversationListItem
                  item={item}
                  isSelected={item.conversation.id === selectedId}
                  isCallHere={activeCallConversationId === item.conversation.id}
                  isMuted={isConversationMuted(item.conversation.id)}
                  onSelect={() => onSelectConversation(item.conversation.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

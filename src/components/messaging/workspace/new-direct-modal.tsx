"use client";

import { UserStatusLine } from "@/components/profile/presence-indicators";
import { useRef } from "react";
import { UserAvatar } from "@/components/social/user-avatar";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitOpenFriendshipsDrawer } from "@/lib/social-events";
import type { FriendshipListItem } from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface NewDirectModalProps {
  isOpen: boolean;
  friends: FriendshipListItem[];
  filteredDirectFriends: FriendshipListItem[];
  newDirectSearch: string;
  creatingDirect: boolean;
  isOnline: boolean;
  onClose: () => void;
  onSearchChange: (value: string) => void;
  onStartDirectConversation: (friendId: string) => void;
}

export function NewDirectModal({
  isOpen,
  friends,
  filteredDirectFriends,
  newDirectSearch,
  creatingDirect,
  isOnline,
  onClose,
  onSearchChange,
  onStartDirectConversation,
}: NewDirectModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    open: isOpen,
    containerRef: dialogRef,
    onClose,
  });

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-new-direct-title"
      className="codit-safe-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs"
    >
      <div aria-hidden="true" onClick={onClose} className="fixed inset-0" />

      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] "
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2
              id="codit-new-direct-title"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              {t("conversationListSidebar.newMessage")}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("newDirect.onlyAcceptedFriendsCanExchangeDirect")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {friends.length === 0 ? (
            <div className="space-y-3 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-5 text-center">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {t("newDirect.youHaveNoAcceptedFriendsYet")}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {t("newDirect.addPeopleBy")} <code className="font-mono">{t("community.handle")}</code>{" "}
                {t("newDirect.toUnlockMessagesAndVoiceCalls")}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  emitOpenFriendshipsDrawer("find");
                }}
                className="inline-flex min-h-10 items-center justify-center rounded-full bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
              >
                {t("newDirect.searchPeopleBy")}
              </button>
            </div>
          ) : (
            <>
              <input
                type="search"
                value={newDirectSearch}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={t("newDirect.filterFriendsByUsernameOrName")}
                aria-label={t("createGroup.filterFriends")}
                className="min-h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
              <ul className="space-y-2">
                {filteredDirectFriends.map(({ profile: friend }) => (
                  <li key={friend.id}>
                    <button
                      type="button"
                      disabled={creatingDirect || !isOnline}
                      onClick={() => onStartDirectConversation(friend.id)}
                      className="flex w-full items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-2.5 text-left transition-colors hover:border-[var(--accent-primary)] disabled:opacity-60"
                    >
                      <UserAvatar
                        userId={friend.id}
                        name={friend.full_name}
                        username={friend.username}
                        avatarUrl={friend.avatar_url}
                        avatarPath={friend.avatar_path}
                        size="sm"
                        className="rounded-full"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-[var(--text-primary)]">
                          {friend.full_name}
                        </p>
                        <p className="truncate font-mono text-xs text-[var(--accent-primary-hover)]">
                          @{friend.username}
                        </p>
                        <UserStatusLine userId={friend.id} />
                      </div>
                      <span className="rounded-full bg-accent-soft px-3 py-1 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                        {t("newDirect.chat")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

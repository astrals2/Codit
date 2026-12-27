"use client";

import { UserStatusLine } from "@/components/profile/presence-indicators";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UserAvatar } from "@/components/social/user-avatar";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import {
  MAX_GROUP_INVITEES,
  MAX_GROUP_MEMBERS,
  MAX_GROUP_TITLE_LENGTH,
} from "@/modules/messaging/messaging-schemas";
import type { FriendshipListItem } from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface CreateGroupModalProps {
  isOpen: boolean;
  friends: FriendshipListItem[];
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onCreateGroup: (title: string, memberIds: string[]) => Promise<void>;
  onOpenFindFriends: () => void;
}

export function CreateGroupModal({
  isOpen,
  friends,
  isSubmitting,
  error,
  onClose,
  onCreateGroup,
  onOpenFindFriends,
}: CreateGroupModalProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    open: isOpen,
    containerRef: dialogRef,
    onClose,
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const totalMembers = selectedIds.length + 1;
  const limitReached = selectedIds.length >= MAX_GROUP_INVITEES;
  const normalizedSearch = search.trim().toLowerCase().replace(/^@+/, "");

  const filteredFriends = friends.filter(({ profile }) => {
    if (!normalizedSearch) {
      return true;
    }
    return (
      profile.username.toLowerCase().includes(normalizedSearch) ||
      profile.full_name.toLowerCase().includes(normalizedSearch)
    );
  });

  function toggleFriend(friendId: string) {
    setLocalError(null);
    setSelectedIds((current) => {
      if (current.includes(friendId)) {
        return current.filter((item) => item !== friendId);
      }
      if (current.length >= MAX_GROUP_INVITEES) {
        setLocalError(
          t("createGroup.aCoditGroupHoldsAtMost", { max: MAX_GROUP_MEMBERS, invitees: MAX_GROUP_INVITEES }),
        );
        return current;
      }
      return [...current, friendId];
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setLocalError(t("createGroup.enterANameForTheGroup"));
      return;
    }
    if (selectedIds.length === 0) {
      setLocalError(t("createGroup.pickAtLeast1AcceptedFriend"));
      return;
    }

    await onCreateGroup(trimmedTitle, selectedIds);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-create-group-title"
      className="codit-safe-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs"
    >
      <div aria-hidden="true" onClick={onClose} className="fixed inset-0" />

      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="space-y-1">
            <h2
              id="codit-create-group-title"
              className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
            >
              {t("createGroup.newGroupWithFriends")}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("createGroup.onlyAcceptedFriendsCanJoinLimit")}{" "}
              <strong className="text-[var(--text-primary)]">
                {MAX_GROUP_MEMBERS} pessoas
              </strong>{" "}
              {t("createGroup.inTheGroup")}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            <div className="space-y-1.5">
              <label
                htmlFor="codit-group-name-input"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("createGroup.groupName")}
              </label>
              <input
                id="codit-group-name-input"
                type="text"
                maxLength={MAX_GROUP_TITLE_LENGTH}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t("createGroup.eGPythonProjectGroupReact")}
                className="min-h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("createGroup.pickFriends")} ({selectedIds.length}/{MAX_GROUP_INVITEES})
              </p>
              <span
                className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-semibold ${
                  limitReached
                    ? "border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--accent-primary-hover)]"
                }`}
              >
                {t("createGroup.totalInTheGroup")} {totalMembers}/{MAX_GROUP_MEMBERS} pessoas
              </span>
            </div>

            {friends.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-5 text-center">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("createGroup.youHaveNoAcceptedFriendsTo")}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("createGroup.addClassmatesBy")}{" "}
                  <code className="font-mono">{t("community.handle")}</code> {t("createGroup.toChatOrCreateGroupsOf")} {MAX_GROUP_MEMBERS} {t("createGroup.people")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFindFriends();
                  }}
                  className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
                >
                  {t("createGroup.addFriendsBy")}
                </button>
              </div>
            ) : (
              <>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("createGroup.filterFriendsByNameOrUsername")}
                  aria-label={t("createGroup.filterFriends")}
                  className="min-h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />

                <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
                  {filteredFriends.length === 0 ? (
                    <li className="rounded-xl border border-dashed border-[var(--border-subtle)] p-4 text-center text-xs text-[var(--text-secondary)]">
                      {t("createGroup.noFriendMatchesTheSearch")}
                    </li>
                  ) : (
                    filteredFriends.map(({ profile }) => {
                      const checked = selectedIds.includes(profile.id);
                      const disabled = !checked && limitReached;
                      return (
                        <li key={profile.id}>
                          <label
                            className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-2.5 transition-colors ${
                              checked
                                ? "border-[var(--accent-primary)] bg-accent-soft/45"
                                : disabled
                                  ? "cursor-not-allowed border-[var(--border-subtle)]/60 bg-[var(--bg-elevated)]/30 opacity-55"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 hover:border-[var(--accent-primary)]/60"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleFriend(profile.id)}
                              className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
                            />
                            <UserAvatar
                              userId={profile.id}
                              name={profile.full_name}
                              username={profile.username}
                              avatarUrl={profile.avatar_url}
                              avatarPath={profile.avatar_path}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-[var(--text-primary)] sm:text-sm">
                                {profile.full_name}
                              </p>
                              <p className="truncate font-mono text-[11px] text-[var(--accent-primary-hover)]">
                                @{profile.username}
                              </p>
                              <UserStatusLine userId={profile.id} />
                            </div>
                          </label>
                        </li>
                      );
                    })
                  )}
                </ul>
              </>
            )}

            {localError || error ? (
              <p
                role="alert"
                className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                {localError ?? error}
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || friends.length === 0}
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90 disabled:opacity-60"
            >
              {isSubmitting ? t("createGroup.creatingGroup") : t("messages.createGroup")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

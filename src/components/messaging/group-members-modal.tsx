"use client";

import { UserStatusLine } from "@/components/profile/presence-indicators";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UserAvatar } from "@/components/social/user-avatar";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import {
  MAX_GROUP_MEMBERS,
  MAX_GROUP_TITLE_LENGTH,
} from "@/modules/messaging/messaging-schemas";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import type { FriendshipListItem } from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface GroupMembersModalProps {
  isOpen: boolean;
  summary: ConversationSummary;
  currentUserId: string;
  friends: FriendshipListItem[];
  isOnline: boolean;
  onClose: () => void;
  onRenameGroup: (title: string) => Promise<void>;
  onAddMembers: (memberIds: string[]) => Promise<void>;
  onRemoveMember: (targetUserId: string) => Promise<void>;
  onLeaveGroup: () => Promise<void>;
}

export function GroupMembersModal({
  isOpen,
  summary,
  currentUserId,
  friends,
  isOnline,
  onClose,
  onRenameGroup,
  onAddMembers,
  onRemoveMember,
  onLeaveGroup,
}: GroupMembersModalProps) {
  const { t } = useI18n();
  const [titleInput, setTitleInput] = useState(
    summary.conversation.title ?? summary.displayTitle,
  );
  const [selectedNewIds, setSelectedNewIds] = useState<string[]>([]);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalNotice, setModalNotice] = useState<string | null>(null);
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

  const isOwner = summary.currentMember.role === "owner";
  const activeMemberIds = new Set(summary.members.map((m) => m.member.user_id));
  const remainingSlots = Math.max(
    0,
    MAX_GROUP_MEMBERS - summary.activeMemberCount,
  );
  const availableFriends = friends.filter(
    ({ profile }) => !activeMemberIds.has(profile.id),
  );

  function toggleNewFriend(friendId: string) {
    setModalError(null);
    setSelectedNewIds((current) => {
      if (current.includes(friendId)) {
        return current.filter((item) => item !== friendId);
      }
      if (current.length >= remainingSlots) {
        setModalError(
          t("groupMembers.thisGroupOnlyHasSlotsSpot", { slots: remainingSlots, max: MAX_GROUP_MEMBERS }),
        );
        return current;
      }
      return [...current, friendId];
    });
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      setModalError(t("groupMembers.connectToTheInternetToRename"));
      return;
    }

    const trimmed = titleInput.trim();
    if (!trimmed) {
      setModalError(t("groupMembers.enterAValidNameForThe"));
      return;
    }

    setBusyAction("rename");
    setModalError(null);
    setModalNotice(null);
    try {
      await onRenameGroup(trimmed);
      setModalNotice(t("groupMembers.groupNameUpdated"));
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : t("groupMembers.couldNotRenameTheGroup"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddSubmit() {
    if (!isOnline) {
      setModalError(t("groupMembers.connectToTheInternetToAdd"));
      return;
    }
    if (selectedNewIds.length === 0) {
      setModalError(t("groupMembers.pickAtLeast1FriendTo"));
      return;
    }

    setBusyAction("add");
    setModalError(null);
    setModalNotice(null);
    try {
      await onAddMembers(selectedNewIds);
      setSelectedNewIds([]);
      setModalNotice(t("groupMembers.friendsAddedToTheGroup"));
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : t("groupMembers.couldNotAddMembersToThe"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRemove(targetUserId: string) {
    if (!isOnline) {
      setModalError(t("groupMembers.connectToTheInternetToRemove"));
      return;
    }

    setBusyAction(`remove:${targetUserId}`);
    setModalError(null);
    setModalNotice(null);
    try {
      await onRemoveMember(targetUserId);
      setModalNotice(t("groupMembers.personRemovedFromTheGroup"));
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : t("groupMembers.couldNotRemoveThisPerson"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLeave() {
    if (!isOnline) {
      setModalError(t("groupMembers.connectToTheInternetToLeave"));
      return;
    }

    setBusyAction("leave");
    setModalError(null);
    try {
      await onLeaveGroup();
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : t("groupMembers.couldNotLeaveTheGroup"),
      );
      setBusyAction(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-group-members-title"
      className="codit-safe-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs"
    >
      <div aria-hidden="true" onClick={onClose} className="fixed inset-0" />

      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div>
            <h2
              id="codit-group-members-title"
              className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
            >
              {t("groupMembers.peopleInTheGroup")}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {summary.activeMemberCount} de {MAX_GROUP_MEMBERS} {t("groupMembers.activePeople")}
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

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {modalError ? (
            <p
              role="alert"
              className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              {modalError}
            </p>
          ) : null}

          {modalNotice ? (
            <p
              role="status"
              className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              {modalNotice}
            </p>
          ) : null}

          {isOwner ? (
            <form
              onSubmit={(event) => void handleRenameSubmit(event)}
              className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-3.5"
            >
              <label
                htmlFor="codit-group-rename-input"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("groupMembers.renameGroup")}
              </label>
              <div className="flex gap-2">
                <input
                  id="codit-group-rename-input"
                  type="text"
                  maxLength={MAX_GROUP_TITLE_LENGTH}
                  value={titleInput}
                  onChange={(event) => setTitleInput(event.target.value)}
                  className="min-h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null || !isOnline}
                  className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90 disabled:opacity-60"
                >
                  {busyAction === "rename" ? "..." : t("chat.action.save")}
                </button>
              </div>
            </form>
          ) : null}

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-[var(--text-primary)]">
              {t("groupMembers.members")} ({summary.activeMemberCount}/{MAX_GROUP_MEMBERS})
            </h3>
            <ul className="space-y-2">
              {summary.members.map(({ member, profile }) => {
                const isSelf = member.user_id === currentUserId;
                return (
                  <li
                    key={member.user_id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        userId={profile.id}
                        name={profile.full_name}
                        username={profile.username}
                        avatarUrl={profile.avatar_url}
                        avatarPath={profile.avatar_path}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={`/comunidade/perfil?u=${encodeURIComponent(profile.username)}`}
                            onClick={onClose}
                            className="truncate text-xs font-bold text-[var(--text-primary)] hover:underline sm:text-sm"
                          >
                            {profile.full_name}
                          </Link>
                          {member.role === "owner" ? (
                            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                              Admin
                            </span>
                          ) : null}
                          {isSelf ? (
                            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                              {t("gamePlus.pair.you")}
                            </span>
                          ) : null}
                        </div>
                        <p className="truncate font-mono text-[11px] text-[var(--accent-primary-hover)]">
                          @{profile.username}
                        </p>
                        <UserStatusLine userId={profile.id} />
                      </div>
                    </div>

                    {isOwner && !isSelf ? (
                      <button
                        type="button"
                        disabled={busyAction !== null || !isOnline}
                        onClick={() => void handleRemove(member.user_id)}
                        className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--status-error)]/20 disabled:opacity-60"
                      >
                        {busyAction === `remove:${member.user_id}`
                          ? "..."
                          : t("classroom.remove")}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[var(--text-primary)]">
                {t("groupMembers.addFriends")}
              </h3>
              <span className="text-[11px] text-[var(--text-secondary)]">
                {t("groupMembers.spots")} {remainingSlots}
              </span>
            </div>

            {remainingSlots === 0 ? (
              <p className="rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                {t("groupMembers.thisGroupReachedTheLimitOf")} {MAX_GROUP_MEMBERS}{" "}
                {t("createGroup.people")}
              </p>
            ) : availableFriends.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-3.5 text-center text-xs text-[var(--text-secondary)]">
                {t("groupMembers.allYourAcceptedFriendsAreAlready")}
              </p>
            ) : (
              <div className="space-y-2.5">
                <ul className="max-h-44 space-y-2 overflow-y-auto pr-1">
                  {availableFriends.map(({ profile }) => {
                    const checked = selectedNewIds.includes(profile.id);
                    const disabled =
                      !checked && selectedNewIds.length >= remainingSlots;
                    return (
                      <li key={profile.id}>
                        <label
                          className={`flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                            checked
                              ? "border-[var(--accent-primary)] bg-accent-soft/45"
                              : disabled
                                ? "cursor-not-allowed border-[var(--border-subtle)]/60 opacity-55"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30 hover:border-[var(--accent-primary)]/60"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleNewFriend(profile.id)}
                            className="h-4 w-4 accent-[var(--accent-primary)]"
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
                            <p className="truncate text-xs font-bold text-[var(--text-primary)]">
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
                  })}
                </ul>
                <button
                  type="button"
                  disabled={
                    selectedNewIds.length === 0 ||
                    busyAction !== null ||
                    !isOnline
                  }
                  onClick={() => void handleAddSubmit()}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90 disabled:opacity-60"
                >
                  {busyAction === "add"
                    ? t("groupMembers.adding")
                    : t("groupMembers.addSelectedCount", { count: selectedNewIds.length })}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 px-5 py-3.5">
          {confirmLeave ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                {t("groupMembers.leaveThisGroup")}
              </span>
              <button
                type="button"
                disabled={busyAction !== null || !isOnline}
                onClick={() => void handleLeave()}
                className="inline-flex min-h-9 items-center justify-center rounded-xl bg-[var(--status-error)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--status-error)] disabled:opacity-60"
              >
                {busyAction === "leave" ? t("groupMembers.leaving") : t("account.confirmSignOut")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                {t("common.cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLeave(true)}
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--status-error)]/20"
            >
              {t("groupMembers.leaveGroup")}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            {t("groupMembers.done")}
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { UserStatusLine } from "@/components/profile/presence-indicators";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { FriendshipActionButton } from "@/components/social/friendship-action-button";
import { PairStreakAction } from "@/components/gamification/pair-streak-action";
import { UserAvatar } from "@/components/social/user-avatar";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import {
  emitFriendshipsChanged,
  type FriendshipsDrawerTab,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { PublicProfileRow } from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { formatHandle } from "@/modules/social/social-schemas";
import {
  acceptFriendRequest,
  removeFriendship,
  resolveRelationStatus,
  searchCommunityUsers,
  SocialServiceError,
  type UserFriendshipsBundle,
} from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

export interface FriendshipsDrawerProps {
  isOpen: boolean;
  activeTab: FriendshipsDrawerTab;
  friendshipsBundle: UserFriendshipsBundle;
  isLoading: boolean;
  error: string | null;
  onSelectTab: (tab: FriendshipsDrawerTab) => void;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export function FriendshipsDrawer({
  isOpen,
  activeTab,
  friendshipsBundle,
  isLoading,
  error,
  onSelectTab,
  onClose,
  onRefresh,
}: FriendshipsDrawerProps) {
  const { t } = useI18n();
  const isOnline = useIsOnline();
  const { user, profile, isConfigured } = useAuth();
  const userId = user?.id ?? null;

  const [copiedOwnHandle, setCopiedOwnHandle] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [peopleQuery, setPeopleQuery] = useState("");
  const [peopleResults, setPeopleResults] = useState<PublicProfileRow[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [hasLoadedPeople, setHasLoadedPeople] = useState(false);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);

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

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (
      !isOpen ||
      activeTab !== "find" ||
      !userId ||
      !isConfigured ||
      hasLoadedPeople
    ) {
      return;
    }

    let cancelled = false;

    async function fetchInitialPeople() {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      await Promise.resolve();
      if (cancelled) {
        return;
      }
      setPeopleLoading(true);
      setPeopleError(null);
      try {
        const usersData = await searchCommunityUsers("", { limit: 16 }, client);
        if (!cancelled) {
          setPeopleResults(usersData);
          setHasLoadedPeople(true);
        }
      } catch (err) {
        if (!cancelled) {
          setPeopleError(
            err instanceof Error
              ? err.message
              : translateForScreen("friendships.couldNotLoadPeople"),
          );
        }
      } finally {
        if (!cancelled) {
          setPeopleLoading(false);
        }
      }
    }

    void fetchInitialPeople();

    return () => {
      cancelled = true;
    };
  }, [activeTab, hasLoadedPeople, isConfigured, isOpen, userId]);

  if (!isOpen) {
    return null;
  }

  const incomingCount = friendshipsBundle.incomingRequests.length;
  const outgoingCount = friendshipsBundle.outgoingRequests.length;
  const totalRequests = incomingCount + outgoingCount;
  const ownHandle = formatHandle(profile?.username);

  async function runPeopleSearch(query: string) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setPeopleLoading(true);
    setPeopleError(null);
    try {
      const usersData = await searchCommunityUsers(
        query,
        { limit: 16 },
        client,
      );
      setPeopleResults(usersData);
      setHasLoadedPeople(true);
    } catch (err) {
      if (err instanceof SocialServiceError) {
        setPeopleError(err.message);
      } else {
        setPeopleError(t("friendships.couldNotSearchForPeopleRight"));
      }
    } finally {
      setPeopleLoading(false);
    }
  }

  function handlePeopleSearchChange(nextValue: string) {
    setPeopleQuery(nextValue);
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      void runPeopleSearch(nextValue);
    }, 320);
  }

  function handlePeopleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    void runPeopleSearch(peopleQuery);
  }

  async function handleCopyOwnHandle() {
    if (!profile?.username) {
      return;
    }
    try {
      await navigator.clipboard.writeText(formatHandle(profile.username));
      setCopiedOwnHandle(true);
      setTimeout(() => setCopiedOwnHandle(false), 2000);
    } catch {
      setActionError(t("community.error.copyHandle"));
    }
  }

  async function handleAcceptIncoming(friendshipId: string, fullName: string) {
    if (!userId || !isOnline) {
      setActionError(t("friendships.connectToTheInternetToAccept"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setBusyRequestId(friendshipId);
    setActionError(null);
    setActionMessage(null);
    try {
      await acceptFriendRequest(userId, friendshipId, client);
      setActionMessage(t("friendships.youAndNameAreNowFriends", { name: fullName }));
      await onRefresh();
      emitFriendshipsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t("friendships.couldNotAcceptTheRequest"),
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleRemoveRequest(
    friendshipId: string,
    feedbackText: string,
  ) {
    if (!userId || !isOnline) {
      setActionError(t("friendships.connectToTheInternetToUpdate"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setBusyRequestId(friendshipId);
    setActionError(null);
    setActionMessage(null);
    try {
      await removeFriendship(userId, friendshipId, client);
      setActionMessage(feedbackText);
      await onRefresh();
      emitFriendshipsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t("friendships.couldNotUpdateThisRequest"),
      );
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleFriendshipMutation() {
    setActionError(null);
    await onRefresh();
    emitFriendshipsChanged();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-friendships-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
    >
      <div aria-hidden="true" onClick={onClose} className="fixed inset-0" />

      <aside
        ref={dialogRef}
        className="codit-safe-x relative z-10 flex h-full w-full max-w-md flex-col overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl md:my-4 md:mr-4 md:h-auto md:rounded-2xl md:border"
      >
        {/* Cabeçalho do painel */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 pb-4 pt-[calc(1rem+var(--codit-safe-top))] sm:px-5 md:pb-5 md:pt-5">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-[var(--accent-primary-hover)]"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <h2
                id="codit-friendships-drawer-title"
                className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
              >
                {t("friendships.friends")}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("friendships.manageFriendsReceivedRequestsAndQuick")}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("friendships.closeFriendsPanel")}
            className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        {/* Conteúdo rolável */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--codit-safe-bottom))] sm:px-5 sm:pt-5 sm:pb-[calc(1.25rem+var(--codit-safe-bottom))]">
          {!userId ? (
            <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-6 text-center">
              <div className="flex justify-center">
                <OctopyBadge
                  size={52}
                  variant="happy"
                  decorative={false}
                  className="rounded-2xl shadow-xs"
                />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  {t("friendships.connectWithClassmatesOnCodit")}
                </h3>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {t("friendships.signInToAddFriendsBy")}{" "}
                  <code className="font-mono">{t("community.handle")}</code>, {t("friendships.acceptRequestsAndSeeFriendsOnly")}
                </p>
              </div>
              <div className="flex flex-col gap-2.5 pt-1">
                <Link
                  href="/auth"
                  onClick={onClose}
                  className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
                >
                  {t("friendships.signInCreateAccount")}
                </Link>
                <Link
                  href="/comunidade"
                  onClick={onClose}
                  className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  {t("friendships.exploreTheCommunity")}
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Faixa com @ do próprio usuário + Atualizar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] text-[var(--text-secondary)]">{t("friendships.yourUsername")}</p>
                  <p className="truncate font-mono text-xs font-bold text-[var(--accent-primary-hover)]">
                    {ownHandle || t("friendships.setYourInProfile")}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {profile?.username ? (
                    <button
                      type="button"
                      onClick={() => void handleCopyOwnHandle()}
                      className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                    >
                      {copiedOwnHandle ? t("friendships.copied") : t("community.copyHandle")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void onRefresh()}
                    disabled={isLoading || !isOnline || !isConfigured}
                    className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                  >
                    {isLoading ? "..." : t("community.refresh")}
                  </button>
                </div>
              </div>

              {!isConfigured ? (
                <div
                  role="status"
                  className="rounded-xl border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-3.5 text-xs leading-relaxed text-[var(--text-primary)]"
                >
                  {t("messages.set")}{" "}
                  <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code> e{" "}
                  <code className="font-mono">
                    NEXT_PUBLIC_SUPABASE_ANON_KEY
                  </code>{" "}
                  no <code className="font-mono">.env.local</code> {t("friendships.toLoadYourFriends")}
                </div>
              ) : null}

              {error || actionError ? (
                <p
                  role="alert"
                  className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {actionError ?? error}
                </p>
              ) : null}

              {actionMessage ? (
                <p
                  role="status"
                  className="rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {actionMessage}
                </p>
              ) : null}

              {/* Abas do painel de amizades */}
              <div
                role="tablist"
                aria-label={t("friendships.friendsSections")}
                className="grid grid-cols-3 gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "friends"}
                  onClick={() => onSelectTab("friends")}
                  className={`min-h-9 rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "friends"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("nav.friends")} ({friendshipsBundle.friends.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "requests"}
                  onClick={() => onSelectTab("requests")}
                  className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "requests"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>{t("friendships.requests")}</span>
                  {incomingCount > 0 ? (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1 text-[11px] font-bold text-[var(--accent-primary-fg)]">
                      {incomingCount}
                    </span>
                  ) : totalRequests > 0 ? (
                    <span className="text-[11px] opacity-75">
                      ({totalRequests})
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "find"}
                  onClick={() => onSelectTab("find")}
                  className={`min-h-9 rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "find"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("friendships.add")}
                </button>
              </div>

              {activeTab === "friends" ? (
                friendshipsBundle.friends.length === 0 ? (
                  <div className="space-y-3 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-6 text-center">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {t("friendships.youHaveNotAddedFriendsOn")}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t("friendships.searchForClassmatesBy")} <code className="font-mono">@</code>{" "}
                      {t("friendships.toTradeFeedbackAndSeeFriends")}
                    </p>
                    <button
                      type="button"
                      onClick={() => onSelectTab("find")}
                      className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
                    >
                      {t("friendships.findPeopleBy")}
                    </button>
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {friendshipsBundle.friends.map(
                      ({ friendship, profile: friend }) => {
                        const profileHref = `/comunidade/perfil?u=${encodeURIComponent(friend.username)}`;
                        return (
                          <li
                            key={friendship.id}
                            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-3.5"
                          >
                            <div className="flex items-start gap-3">
                              <UserAvatar
                                userId={friend.id}
                                name={friend.full_name}
                                username={friend.username}
                                avatarUrl={friend.avatar_url}
                                avatarPath={friend.avatar_path}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <Link
                                  href={profileHref}
                                  onClick={onClose}
                                  className="block truncate text-sm font-bold text-[var(--text-primary)] hover:underline"
                                >
                                  {friend.full_name}
                                </Link>
                                <p className="truncate font-mono text-xs font-semibold text-[var(--accent-primary-hover)]">
                                  @{friend.username}
                                </p>
                                <UserStatusLine userId={friend.id} />
                                {friend.bio ? (
                                  <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                                    {friend.bio}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Link
                                  href={`/mensagens?dm=${encodeURIComponent(friend.id)}`}
                                  onClick={onClose}
                                  className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90"
                                >
                                  {t("admin.reports.target.message")}
                                </Link>
                                <Link
                                  href={profileHref}
                                  onClick={onClose}
                                  className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                                >
                                  {t("nav.route.profile")}
                                </Link>
                              </div>
                              <FriendshipActionButton
                                viewerId={userId}
                                targetUserId={friend.id}
                                relation={{
                                  status: "friends",
                                  friendshipId: friendship.id,
                                }}
                                isOnline={isOnline}
                                onChanged={handleFriendshipMutation}
                                onError={setActionError}
                              />
                              <PairStreakAction targetUserId={friend.id} disabled={!isOnline} />
                            </div>
                          </li>
                        );
                      },
                    )}
                  </ul>
                )
              ) : activeTab === "requests" ? (
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {t("friendships.receivedRequests")} ({incomingCount})
                    </h3>
                    {incomingCount === 0 ? (
                      <p className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-4 text-center text-xs text-[var(--text-secondary)]">
                        {t("friendships.noRequestsWaitingForYouRight")}
                      </p>
                    ) : (
                      <ul className="space-y-2.5">
                        {friendshipsBundle.incomingRequests.map(
                          ({ friendship, profile: sender }) => (
                            <li
                              key={friendship.id}
                              className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5"
                            >
                              <div className="flex items-center gap-3">
                                <UserAvatar
                                  userId={sender.id}
                                  name={sender.full_name}
                                  username={sender.username}
                                  avatarUrl={sender.avatar_url}
                                  avatarPath={sender.avatar_path}
                                  size="sm"
                                />
                                <div className="min-w-0 flex-1">
                                  <Link
                                    href={`/comunidade/perfil?u=${encodeURIComponent(sender.username)}`}
                                    onClick={onClose}
                                    className="block truncate text-sm font-bold text-[var(--text-primary)] hover:underline"
                                  >
                                    {sender.full_name}
                                  </Link>
                                  <p className="truncate font-mono text-xs text-[var(--accent-primary-hover)]">
                                    @{sender.username}
                                  </p>
                                </div>
                              </div>

                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={
                                    busyRequestId === friendship.id || !isOnline
                                  }
                                  onClick={() =>
                                    void handleAcceptIncoming(
                                      friendship.id,
                                      sender.full_name,
                                    )
                                  }
                                  className="inline-flex min-h-9 flex-1 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90 disabled:opacity-60"
                                >
                                  {busyRequestId === friendship.id
                                    ? "..."
                                    : t("gamePlus.pair.accept")}
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    busyRequestId === friendship.id || !isOnline
                                  }
                                  onClick={() =>
                                    void handleRemoveRequest(
                                      friendship.id,
                                      t("friendships.requestFromNameDeclined", { name: sender.full_name }),
                                    )
                                  }
                                  className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] disabled:opacity-60"
                                >
                                  {t("gamePlus.pair.decline")}
                                </button>
                              </div>
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {t("friendships.sentRequests")} ({outgoingCount})
                    </h3>
                    {outgoingCount === 0 ? (
                      <p className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-4 text-center text-xs text-[var(--text-secondary)]">
                        {t("friendships.noSentRequestsWaitingForA")}
                      </p>
                    ) : (
                      <ul className="space-y-2.5">
                        {friendshipsBundle.outgoingRequests.map(
                          ({ friendship, profile: recipient }) => (
                            <li
                              key={friendship.id}
                              className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <UserAvatar
                                  userId={recipient.id}
                                  name={recipient.full_name}
                                  username={recipient.username}
                                  avatarUrl={recipient.avatar_url}
                                  avatarPath={recipient.avatar_path}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <Link
                                    href={`/comunidade/perfil?u=${encodeURIComponent(recipient.username)}`}
                                    onClick={onClose}
                                    className="block truncate text-sm font-bold text-[var(--text-primary)] hover:underline"
                                  >
                                    {recipient.full_name}
                                  </Link>
                                  <p className="truncate font-mono text-xs text-[var(--accent-primary-hover)]">
                                    @{recipient.username}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={
                                  busyRequestId === friendship.id || !isOnline
                                }
                                onClick={() =>
                                  void handleRemoveRequest(
                                    friendship.id,
                                    t("friendships.requestToNameCanceled", { name: recipient.full_name }),
                                  )
                                }
                                className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                              >
                                {t("common.cancel")}
                              </button>
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <form
                    onSubmit={handlePeopleSearchSubmit}
                    className="flex gap-2"
                  >
                    <label
                      htmlFor="codit-drawer-people-search"
                      className="sr-only"
                    >
                      {t("friendships.searchPeopleByUsernameOrName")}
                    </label>
                    <input
                      id="codit-drawer-people-search"
                      type="search"
                      value={peopleQuery}
                      onChange={(event) =>
                        handlePeopleSearchChange(event.target.value)
                      }
                      placeholder={t("friendships.searchByUsernameOrName")}
                      className="min-h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
                    />
                    <button
                      type="submit"
                      disabled={peopleLoading || !isConfigured || !isOnline}
                      className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] hover:opacity-90 disabled:opacity-60"
                    >
                      {peopleLoading ? "..." : t("nav.search")}
                    </button>
                  </form>

                  {peopleError ? (
                    <p
                      role="alert"
                      className="rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs text-[var(--text-primary)]"
                    >
                      {peopleError}
                    </p>
                  ) : null}

                  {peopleLoading && peopleResults.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-secondary)]">
                      {t("friendships.searchingPeopleOnCodit")}
                    </div>
                  ) : peopleResults.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-5 text-center text-xs text-[var(--text-secondary)]">
                      {t("friendships.noOneFoundForThisSearch")}
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {peopleResults.map((person) => {
                        const relation = resolveRelationStatus(
                          userId,
                          person.id,
                          friendshipsBundle.raw,
                        );
                        const profileHref = `/comunidade/perfil?u=${encodeURIComponent(person.username)}`;
                        return (
                          <li
                            key={person.id}
                            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-3.5"
                          >
                            <div className="flex items-start gap-2.5">
                              <UserAvatar
                                userId={person.id}
                                name={person.full_name}
                                username={person.username}
                                avatarUrl={person.avatar_url}
                                avatarPath={person.avatar_path}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <Link
                                  href={profileHref}
                                  onClick={onClose}
                                  className="block truncate text-sm font-bold text-[var(--text-primary)] hover:underline"
                                >
                                  {person.full_name}
                                </Link>
                                <p className="truncate font-mono text-xs text-[var(--accent-primary-hover)]">
                                  @{person.username}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                              <Link
                                href={profileHref}
                                onClick={onClose}
                                className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                              >
                                {t("studioPlus.publicPage.viewProfile")}
                              </Link>
                              <FriendshipActionButton
                                viewerId={userId}
                                targetUserId={person.id}
                                relation={relation}
                                isOnline={isOnline}
                                onChanged={handleFriendshipMutation}
                                onError={setActionError}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

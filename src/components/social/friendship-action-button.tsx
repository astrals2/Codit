"use client";

import Link from "next/link";
import { useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  acceptFriendRequest,
  removeFriendship,
  sendFriendRequest,
  type SocialRelationSummary,
} from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface FriendshipActionButtonProps {
  viewerId: string | null;
  targetUserId: string;
  relation: SocialRelationSummary;
  isOnline: boolean;
  onChanged: () => Promise<void> | void;
  onError?: (message: string) => void;
}

export function FriendshipActionButton({
  viewerId,
  targetUserId,
  relation,
  isOnline,
  onChanged,
  onError,
}: FriendshipActionButtonProps) {
  const { t } = useI18n();
  const [busyAction, setBusyAction] = useState<
    "add" | "accept" | "remove" | null
  >(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  if (relation.status === "self") {
    return (
      <span className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-hover)]">
        {t("friendshipActionButton.yourProfile")}
      </span>
    );
  }

  if (!viewerId) {
    return (
      <Link
        href="/auth"
        className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
      >
        {t("friendshipActionButton.signInToAdd")}
      </Link>
    );
  }

  async function handleSendRequest() {
    if (!viewerId || !isOnline) {
      onError?.(t("friendshipActionButton.connectToTheInternetToSend"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      onError?.(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setBusyAction("add");
    try {
      await sendFriendRequest(viewerId, targetUserId, client);
      await onChanged();
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : t("friendshipActionButton.couldNotSendTheFriendRequest"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAcceptRequest() {
    if (!viewerId || !relation.friendshipId || !isOnline) {
      onError?.(t("friendships.connectToTheInternetToAccept"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      onError?.(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setBusyAction("accept");
    try {
      await acceptFriendRequest(viewerId, relation.friendshipId, client);
      await onChanged();
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : t("friendships.couldNotAcceptTheRequest"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRemoveFriendship() {
    if (!viewerId || !relation.friendshipId || !isOnline) {
      onError?.(t("friendshipActionButton.connectToTheInternetToUpdate"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      onError?.(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setBusyAction("remove");
    try {
      await removeFriendship(viewerId, relation.friendshipId, client);
      setConfirmingRemove(false);
      await onChanged();
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : t("friendshipActionButton.couldNotUpdateTheFriendship"),
      );
    } finally {
      setBusyAction(null);
    }
  }

  if (relation.status === "none") {
    return (
      <button
        type="button"
        onClick={() => void handleSendRequest()}
        disabled={busyAction !== null || !isOnline}
        className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busyAction === "add" ? t("chat.outbox.sending") : t("friendshipActionButton.addFriend")}
      </button>
    );
  }

  if (relation.status === "outgoing_pending") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex min-h-9 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]">
          {t("friendshipActionButton.requestSent")}
        </span>
        <button
          type="button"
          onClick={() => void handleRemoveFriendship()}
          disabled={busyAction !== null || !isOnline}
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
        >
          {busyAction === "remove" ? t("friendshipActionButton.canceling") : t("common.cancel")}
        </button>
      </div>
    );
  }

  if (relation.status === "incoming_pending") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleAcceptRequest()}
          disabled={busyAction !== null || !isOnline}
          className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
        >
          {busyAction === "accept" ? t("friendshipActionButton.accepting") : t("friendshipActionButton.acceptRequest")}
        </button>
        <button
          type="button"
          onClick={() => void handleRemoveFriendship()}
          disabled={busyAction !== null || !isOnline}
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
        >
          {t("gamePlus.pair.decline")}
        </button>
      </div>
    );
  }

  // relation.status === "friends"
  if (confirmingRemove) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleRemoveFriendship()}
          disabled={busyAction !== null || !isOnline}
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-2.5 py-1 font-mono text-xs font-medium text-[var(--status-error)] transition-opacity hover:opacity-85 disabled:opacity-60"
        >
          {busyAction === "remove" ? t("projectCollaborators.removing") : t("friendshipActionButton.confirmRemoval")}
        </button>
        <button
          type="button"
          onClick={() => setConfirmingRemove(false)}
          disabled={busyAction !== null}
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] hover:border-[var(--border-strong)]"
        >
          {t("friendshipActionButton.keep")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex min-h-9 items-center rounded-md border border-[var(--status-success)]/35 bg-[var(--status-success)]/10 px-2.5 py-1 font-mono text-xs font-medium text-[var(--status-success)]">
        {t("nav.friends")}
      </span>
      <button
        type="button"
        onClick={() => setConfirmingRemove(true)}
        disabled={!isOnline}
        className="inline-flex min-h-9 items-center justify-center rounded-md px-2 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--status-error)] disabled:opacity-60"
      >
        {t("friendshipAction.unfriend")}
      </button>
    </div>
  );
}

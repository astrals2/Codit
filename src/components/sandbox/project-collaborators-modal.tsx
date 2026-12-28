"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitAppToast, emitProblemToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  MAX_COLLABORATORS_PER_PROJECT,
  type ProjectCollaboratorWithProfile,
} from "@/modules/sandbox/collab/collab-schemas";
import {
  buildCollabProblemDetails,
  inviteProjectCollaborator,
  listProjectCollaborators,
  removeProjectCollaborator,
} from "@/modules/sandbox/collab/collab-service";
import {
  listUserFriendships,
  type FriendshipListItem,
} from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface ProjectCollaboratorsModalProps {
  open: boolean;
  ownerId: string;
  projectId: string;
  projectTitle: string;
  onClose: () => void;
  onCollaboratorsChanged: (
    collaborators: ProjectCollaboratorWithProfile[],
  ) => void;
  onCollaboratorRevoked?: (targetUserId: string) => void;
}

export function ProjectCollaboratorsModal({
  open,
  ownerId,
  projectId,
  projectTitle,
  onClose,
  onCollaboratorsChanged,
  onCollaboratorRevoked,
}: ProjectCollaboratorsModalProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [collaborators, setCollaborators] = useState<
    ProjectCollaboratorWithProfile[]
  >([]);
  const [friends, setFriends] = useState<FriendshipListItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  useDialogA11y({
    open,
    containerRef,
    onClose,
  });

  const loadData = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setLoading(true);
    try {
      const [collabItems, friendshipsBundle] = await Promise.all([
        listProjectCollaborators(projectId, client),
        listUserFriendships(ownerId, client),
      ]);
      setCollaborators(collabItems);
      setFriends(friendshipsBundle.friends);
      onCollaboratorsChanged(collabItems);
    } catch (error) {
      emitProblemToast(
        buildCollabProblemDetails(
          error,
          translateForScreen("projectCollaborators.couldNotLoadCollaborators"),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [onCollaboratorsChanged, ownerId, projectId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadData();
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadData, open]);

  const collaboratorIds = useMemo(
    () => new Set(collaborators.map((item) => item.membership.collaborator_id)),
    [collaborators],
  );

  const availableFriends = useMemo(() => {
    const normalized = searchTerm.trim().toLowerCase();
    return friends.filter((item) => {
      if (collaboratorIds.has(item.profile.id)) {
        return false;
      }
      if (!normalized) {
        return true;
      }
      const name = (item.profile.full_name ?? "").toLowerCase();
      const username = (item.profile.username ?? "").toLowerCase();
      return name.includes(normalized) || username.includes(normalized);
    });
  }, [collaboratorIds, friends, searchTerm]);

  const limitReached = collaborators.length >= MAX_COLLABORATORS_PER_PROJECT;

  async function handleInvite(friendId: string, label: string) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setBusyUserId(friendId);
    try {
      await inviteProjectCollaborator(ownerId, projectId, friendId, client);
      emitAppToast({
        tone: "success",
        title: "Convite enviado",
        detail: t("projectCollaborators.inviteSentToName", { name: label }),
        durationMs: 2600,
      });
      await loadData();
    } catch (error) {
      emitProblemToast(
        buildCollabProblemDetails(error, t("projectCollaborators.couldNotSendTheInvite")),
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRemove(targetUserId: string, label: string) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setBusyUserId(targetUserId);
    try {
      await removeProjectCollaborator(ownerId, projectId, targetUserId, client);
      onCollaboratorRevoked?.(targetUserId);
      emitAppToast({
        tone: "info",
        title: "Acesso removido",
        detail: t("projectCollaborators.nameCanNoLongerEditThis", { name: label }),
        durationMs: 2600,
      });
      await loadData();
    } catch (error) {
      emitProblemToast(
        buildCollabProblemDetails(error, t("projectCollaborators.couldNotRemoveTheCollaborator")),
      );
    } finally {
      setBusyUserId(null);
    }
  }

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="codit-collab-modal-title"
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="codit-collab-modal-title"
              className="truncate text-base font-semibold text-[var(--text-primary)]"
            >
              {t("projectCollaborators.liveCollaboration")}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
              {projectTitle || t("projectCollaborators.untitledProject")} · {t("projectCollaborators.upTo")}{" "}
              {MAX_COLLABORATORS_PER_PROJECT} {t("projectCollaborators.invitedFriendsOnlyYouSaveTo")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("projectCollaborators.closeCollaboratorSettings")}
            className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t("projectCollaborators.collaborators")} ({collaborators.length}/
                {MAX_COLLABORATORS_PER_PROJECT})
              </h3>
            </div>

            {loading ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("projectCollaborators.loadingCollaborators")}
              </p>
            ) : collaborators.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-3 text-xs text-[var(--text-muted)]">
                {t("projectCollaborators.noFriendsInvitedYetInviteAn")}
              </p>
            ) : (
              <ul className="space-y-2">
                {collaborators.map(({ membership, profile }) => {
                  const displayName =
                    profile?.full_name?.trim() ||
                    (profile?.username ? `@${profile.username}` : "Estudante");
                  const isBusy = busyUserId === membership.collaborator_id;
                  return (
                    <li
                      key={membership.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {displayName}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {profile?.username ? `@${profile.username} · ` : ""}
                          {membership.status === "accepted"
                            ? t("projectCollaborators.accepted")
                            : t("projectCollaborators.pendingInvite")}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleRemove(
                            membership.collaborator_id,
                            displayName,
                          )
                        }
                        className="min-h-8 shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--danger)] transition-colors hover:border-[var(--danger)] disabled:opacity-50"
                      >
                        {isBusy ? t("projectCollaborators.removing") : t("classroom.remove")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                {t("projectCollaborators.inviteAcceptedFriends")}
              </h3>
              {limitReached ? (
                <span className="font-mono text-[11px] text-[var(--accent-primary)]">
                  {t("projectCollaborators.limitReached")}
                </span>
              ) : null}
            </div>

            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={t("projectCollaborators.filterByNameOrUsername")}
              aria-label={t("projectCollaborators.filterFriendsToInvite")}
              className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />

            {availableFriends.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {friends.length === 0
                  ? t("projectCollaborators.youHaveNoAcceptedFriendsIn")
                  : t("projectCollaborators.noFriendsAvailableToInvite")}
              </p>
            ) : (
              <ul className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {availableFriends.map((item) => {
                  const displayName =
                    item.profile.full_name?.trim() || `@${item.profile.username}`;
                  const isBusy = busyUserId === item.profile.id;
                  return (
                    <li
                      key={item.profile.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {displayName}
                        </p>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          @{item.profile.username}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={limitReached || isBusy}
                        onClick={() =>
                          void handleInvite(item.profile.id, displayName)
                        }
                        className="min-h-8 shrink-0 rounded-md bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                      >
                        {isBusy ? t("chat.outbox.sending") : t("projectCollaborators.invite")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

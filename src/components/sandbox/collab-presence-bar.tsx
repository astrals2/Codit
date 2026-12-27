"use client";

import type {
  CollabConnectionStatus,
  CollabPresencePeer,
} from "@/modules/sandbox/collab/collab-schemas";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface CollabPresenceBarProps {
  isOwner: boolean;
  isCollabActive: boolean;
  status: CollabConnectionStatus;
  peers: CollabPresencePeer[];
  ownerOnline: boolean;
  collaboratorCount: number;
  lastOwnerSavedVersion: number | null;
  onOpenManageModal?: () => void;
  onLeaveCollaboration?: () => void;
}

function getStatusLabel(
  status: CollabConnectionStatus,
  isOwner: boolean,
  ownerOnline: boolean,
  lastOwnerSavedVersion: number | null,
): { text: string; toneClass: string } {
  if (status === "revoked") {
    return {
      text: "Acesso revogado",
      toneClass: "text-[var(--danger)]",
    };
  }
  if (status === "error") {
    return {
      text: translateForScreen("collabPresenceBar.sessionError"),
      toneClass: "text-[var(--danger)]",
    };
  }
  if (status === "reconnecting") {
    return {
      text: "Reconectando...",
      toneClass: "text-[var(--accent-primary)]",
    };
  }
  if (status === "connecting") {
    return {
      text: translateForScreen("connect.phone.submitting"),
      toneClass: "text-[var(--text-muted)]",
    };
  }
  if (!isOwner && !ownerOnline) {
    return {
      text: translateForScreen("collabPresenceBar.ownerOfflineInMemory"),
      toneClass: "text-[var(--accent-primary)]",
    };
  }
  if (!isOwner && lastOwnerSavedVersion !== null) {
    return {
      text: translateForScreen("collabPresenceBar.savedByTheOwnerVversion", { version: lastOwnerSavedVersion }),
      toneClass: "text-[var(--success)]",
    };
  }
  return {
    text: translateForScreen("collabPresenceBar.live"),
    toneClass: "text-[var(--success)]",
  };
}

export function CollabPresenceBar({
  isOwner,
  isCollabActive,
  status,
  peers,
  ownerOnline,
  collaboratorCount,
  lastOwnerSavedVersion,
  onOpenManageModal,
  onLeaveCollaboration,
}: CollabPresenceBarProps) {
  const { t } = useI18n();
  const statusMeta = getStatusLabel(
    status,
    isOwner,
    ownerOnline,
    lastOwnerSavedVersion,
  );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {isCollabActive ? (
        <div
          className="inline-flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1"
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              status === "connected"
                ? "bg-[var(--success)]"
                : status === "reconnecting" || status === "connecting"
                  ? "bg-[var(--accent-primary)] animate-pulse"
                  : "bg-[var(--danger)]"
            }`}
          />
          <span className={`font-mono text-[11px] font-medium ${statusMeta.toneClass}`}>
            {statusMeta.text}
          </span>

          {peers.length > 0 ? (
            <div
              className="flex items-center -space-x-1.5 pl-1"
              aria-label={t("collabPresenceBar.countPeopleInTheSession", { count: peers.length })}
            >
              {peers.map((peer) => (
                <span
                  key={peer.userId}
                  title={`${peer.displayName} (@${peer.username})${peer.isOwner ? ` · ${t("projectCollaborators.owner")}` : ""} · ${peer.activeTab}`}
                  style={{
                    backgroundColor: peer.color,
                    borderColor: "var(--bg-elevated)",
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border font-mono text-[11px] font-bold text-[#111318]"
                >
                  {(peer.displayName || peer.username).slice(0, 1).toUpperCase()}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {isOwner && onOpenManageModal ? (
        <button
          type="button"
          onClick={onOpenManageModal}
          className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
        >
          {t("collabPresenceBar.collaborate")}{collaboratorCount > 0 ? ` (${collaboratorCount})` : ""}
        </button>
      ) : null}

      {!isOwner && onLeaveCollaboration ? (
        <button
          type="button"
          onClick={onLeaveCollaboration}
          className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)]"
        >
          {t("collabPresenceBar.leaveTheProject")}
        </button>
      ) : null}
    </div>
  );
}

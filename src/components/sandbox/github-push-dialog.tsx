"use client";

import { useEffect, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  GitHubServiceError,
  getProjectGitHubLink,
  pushProjectToGitHub,
  suggestBranchName,
  type ProjectGitHubLink,
} from "@/modules/github/github-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

const INPUT_CLASS =
  "min-h-10 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none";

/** Vínculo do projeto com o GitHub (só o dono enxerga, por RLS). */
export function useProjectGitHubLink(projectId: string | null, enabled: boolean) {
  const [state, setState] = useState<{
    projectId: string;
    link: ProjectGitHubLink | null;
  } | null>(null);

  useEffect(() => {
    if (!projectId || !enabled) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    void getProjectGitHubLink(projectId, client).then((link) => {
      if (!cancelled) setState({ projectId, link });
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, enabled]);

  const link = state && state.projectId === projectId ? state.link : null;
  return {
    link: enabled ? link : null,
    setLink: (next: ProjectGitHubLink | null) =>
      projectId ? setState({ projectId, link: next }) : undefined,
  };
}

export function GitHubPushDialog({
  link,
  hasUnsavedChanges,
  isOnline,
  onClose,
  onPushed,
}: {
  link: ProjectGitHubLink;
  hasUnsavedChanges: boolean;
  isOnline: boolean;
  onClose: () => void;
  onPushed: (next: ProjectGitHubLink) => void;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  useDialogA11y({
    open: true,
    containerRef,
    onClose: () => {
      if (!busy) onClose();
    },
    initialFocusRef: messageRef,
  });

  const [message, setMessage] = useState(t("githubPushDialog.updateProjectFromCodit"));
  const [useNewBranch, setUseNewBranch] = useState(false);
  const [newBranch, setNewBranch] = useState(() => suggestBranchName());
  const [error, setError] = useState<string | null>(null);

  async function handlePush() {
    setBusy(true);
    setError(null);
    try {
      const result = await pushProjectToGitHub({
        projectId: link.projectId,
        message: message.trim(),
        newBranch: useNewBranch ? newBranch.trim() : null,
      });
      if (result.status === "no_changes") {
        emitAppToast({
          tone: "info",
          title: t("githubPushDialog.nothingToSend"),
          detail: t("githubPushDialog.theFilesAlreadyMatchBranch", { branch: result.branch }),
        });
        onClose();
        return;
      }
      onPushed({
        ...link,
        branch: result.branch,
        baseCommitSha: result.commitSha,
        lastPushedAt: new Date().toISOString(),
      });
      emitAppToast({
        tone: "success",
        title: "Commit enviado",
        detail: t("githubPushDialog.commitOnRepoBranch", { commit: result.commitSha.slice(0, 7), repo: link.repoFullName, branch: result.branch }),
        action: {
          label: t("githubPushDialog.seeOnGithub"),
          onAction: () => window.open(result.htmlUrl, "_blank", "noopener,noreferrer"),
        },
      });
      onClose();
    } catch (err) {
      if (err instanceof GitHubServiceError && err.code === "remote_changed") {
        setUseNewBranch(true);
      }
      setError(err instanceof Error ? err.message : t("githubPushDialog.couldNotSendToGithub"));
    } finally {
      setBusy(false);
    }
  }

  const blocked =
    busy ||
    !isOnline ||
    hasUnsavedChanges ||
    !message.trim() ||
    (useNewBranch && !newBranch.trim());

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-push-title"
        className="w-full max-w-md space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)]"
      >
        <div>
          <h2 id="github-push-title" className="text-base font-semibold">
            {t("studio.github.push")}
          </h2>
          <p className="mt-0.5 break-all font-mono text-xs text-[var(--text-secondary)]">
            {link.repoFullName}@{link.branch}
            {link.rootPath ? t("githubPushDialog.path", { path: link.rootPath }) : ""}
          </p>
        </div>

        {hasUnsavedChanges ? (
          <p role="status" className="text-xs text-[var(--text-secondary)]">
            {t("githubPushDialog.waitForTheSaveToFinish")}
          </p>
        ) : null}

        <div className="space-y-1">
          <label htmlFor="github-push-message" className="text-xs font-medium text-[var(--text-secondary)]">
            {t("githubPushDialog.commitMessage")}
          </label>
          <input
            ref={messageRef}
            id="github-push-message"
            value={message}
            maxLength={500}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !blocked) {
                event.preventDefault();
                void handlePush();
              }
            }}
            className={INPUT_CLASS}
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={useNewBranch}
            onChange={(event) => setUseNewBranch(event.target.checked)}
            className="size-4 accent-[var(--accent-primary)]"
          />
          {t("githubPushDialog.sendToANewBranch")}
        </label>
        {useNewBranch ? (
          <div className="space-y-1">
            <label htmlFor="github-push-branch" className="sr-only">
              {t("githubPushDialog.newBranchName")}
            </label>
            <input
              id="github-push-branch"
              value={newBranch}
              maxLength={200}
              onChange={(event) => setNewBranch(event.target.value)}
              className={`${INPUT_CLASS} font-mono`}
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              {t("githubPushDialog.theNewBranchStartsFromThe")}
            </p>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-[var(--status-error)]">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void handlePush()}
            disabled={blocked}
            className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? t("chatPlus.help.sending") : t("githubPushDialog.sendCommit")}
          </button>
        </div>
      </div>
    </div>
  );
}

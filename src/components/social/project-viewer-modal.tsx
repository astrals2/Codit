"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  formatDatePtBr,
  SANDBOX_LANGUAGE_LABELS,
  SANDBOX_VISIBILITY_LABEL_KEYS,
} from "@/components/social/social-labels";
import { UserAvatar } from "@/components/social/user-avatar";
import { CopyPublicLinkButton } from "@/components/social/copy-public-link-button";
import { importWithRetry } from "@/lib/lazy-import";
import { isPubliclyLinkableVisibility } from "@/modules/social/public-project-link";
import { ReportBlockModal } from "@/components/social/report-block-modal";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { SandboxProjectRow } from "@/lib/supabase/database.types";
import {
  cloneProjectToMySandbox,
  createProjectComment,
  deleteProjectComment,
  listProjectComments,
  SocialServiceError,
  toggleProjectLike,
  type CommunityProjectCard,
  type ProjectCommentWithAuthor,
} from "@/modules/social/social-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const ProjectHtmlPreview = dynamic(
  () => importWithRetry(() => import("@/components/social/project-html-preview")).then((m) => m.ProjectHtmlPreview),
  { ssr: false },
);

export interface ProjectViewerModalProps {
  item: CommunityProjectCard;
  viewerId: string | null;
  isOnline: boolean;
  onClose: () => void;
  onProjectMetaChange?: (
    projectId: string,
    patch: Partial<
      Pick<
        CommunityProjectCard,
        "likesCount" | "commentsCount" | "likedByViewer"
      >
    >,
  ) => void;
  onMigrationMissing?: () => void;
}

export function ProjectViewerModal({
  item,
  viewerId,
  isOnline,
  onClose,
  onProjectMetaChange,
  onMigrationMissing,
}: ProjectViewerModalProps) {
  const { t } = useI18n();
  const { project, author } = item;
  const canPreviewHtml = project.primary_language === "html_css_js";

  const [viewMode, setViewMode] = useState<"code" | "preview">("code");
  const [likesCount, setLikesCount] = useState(item.likesCount);
  const [likedByViewer, setLikedByViewer] = useState(item.likedByViewer);
  const [togglingLike, setTogglingLike] = useState(false);

  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [cloning, setCloning] = useState(false);
  const [clonedProject, setClonedProject] = useState<SandboxProjectRow | null>(
    null,
  );
  const [actionError, setActionError] = useState<string | null>(null);

  const [comments, setComments] = useState<ProjectCommentWithAuthor[]>([]);
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null,
  );
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const loadingComments = loadedProjectId !== project.id;
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    open: true,
    containerRef: dialogRef,
    onClose,
  });

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function fetchComments() {
      const client = getSupabaseClient();
      if (!client) {
        if (!cancelled) {
          setCommentsError(translateForScreen("projects.supabaseClientIsNotConfigured"));
          setLoadedProjectId(project.id);
        }
        return;
      }

      try {
        const list = await listProjectComments(project.id, client);
        if (!cancelled) {
          setComments(list);
          setCommentsError(null);
          setLoadedProjectId(project.id);
        }
      } catch (error) {
        if (!cancelled) {
          if (error instanceof SocialServiceError && error.isMigrationMissing) {
            onMigrationMissing?.();
          }
          setCommentsError(
            error instanceof Error
              ? error.message
              : translateForScreen("projectViewer.couldNotLoadTheComments"),
          );
          setLoadedProjectId(project.id);
        }
      }
    }

    void fetchComments();

    return () => {
      cancelled = true;
    };
  }, [onMigrationMissing, project.id]);

  async function handleToggleLike() {
    setActionError(null);
    if (!viewerId) {
      setActionError(t("projectViewer.signInToLikeCommunityProjects"));
      return;
    }
    if (!isOnline) {
      setActionError(t("projectViewer.connectToTheInternetToLike"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setActionError(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setTogglingLike(true);
    try {
      const result = await toggleProjectLike(
        viewerId,
        project.id,
        likedByViewer,
        client,
      );
      const nextCount = Math.max(
        0,
        likesCount + (result.liked === likedByViewer ? 0 : result.liked ? 1 : -1),
      );
      setLikedByViewer(result.liked);
      setLikesCount(nextCount);
      onProjectMetaChange?.(project.id, {
        likedByViewer: result.liked,
        likesCount: nextCount,
      });
    } catch (error) {
      if (error instanceof SocialServiceError && error.isMigrationMissing) {
        onMigrationMissing?.();
      }
      setActionError(
        error instanceof Error
          ? error.message
          : t("projectViewer.couldNotRegisterYourLike"),
      );
    } finally {
      setTogglingLike(false);
    }
  }

  async function handleCopyCode() {
    setCopyFeedback(null);
    setActionError(null);
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard) {
        throw new Error(t("projectViewer.clipboardUnavailable"));
      }
      await navigator.clipboard.writeText(project.source_code);
      setCopyFeedback(t("projectViewer.codeCopied"));
    } catch {
      setActionError(
        t("projectViewer.couldNotCopyAutomaticallySelectThe"),
      );
    }
  }

  async function handleCloneProject() {
    setActionError(null);
    setClonedProject(null);
    if (!viewerId) {
      setActionError(t("projectViewer.signInToCloneProjectsTo"));
      return;
    }
    if (!isOnline) {
      setActionError(t("projectViewer.connectToTheInternetToClone"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setActionError(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setCloning(true);
    try {
      const created = await cloneProjectToMySandbox(viewerId, project, client);
      setClonedProject(created);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : t("projectViewer.couldNotCloneTheMiniProject"),
      );
    } finally {
      setCloning(false);
    }
  }

  async function handleSubmitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCommentsError(null);

    if (!viewerId) {
      setCommentsError(t("projectViewer.signInToCommentOnThis"));
      return;
    }
    if (!isOnline) {
      setCommentsError(t("projectViewer.connectToTheInternetToSend"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setCommentsError(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setSubmittingComment(true);
    try {
      const created = await createProjectComment(
        viewerId,
        project.id,
        commentInput,
        client,
      );
      const nextComments = [...comments, created];
      setComments(nextComments);
      setCommentInput("");
      onProjectMetaChange?.(project.id, {
        commentsCount: nextComments.length,
      });
    } catch (error) {
      if (error instanceof SocialServiceError && error.isMigrationMissing) {
        onMigrationMissing?.();
      }
      setCommentsError(
        error instanceof Error
          ? error.message
          : t("projectViewer.couldNotPostTheComment"),
      );
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!isOnline) {
      setCommentsError(t("projectViewer.connectToTheInternetToDelete"));
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setCommentsError(t("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setDeletingCommentId(commentId);
    setCommentsError(null);
    try {
      const removed = await deleteProjectComment(commentId, client);
      if (removed) {
        const nextComments = comments.filter(
          (entry) => entry.comment.id !== commentId,
        );
        setComments(nextComments);
        onProjectMetaChange?.(project.id, {
          commentsCount: nextComments.length,
        });
      }
    } catch (error) {
      setCommentsError(
        error instanceof Error
          ? error.message
          : t("projectViewer.couldNotDeleteTheComment"),
      );
    } finally {
      setDeletingCommentId(null);
    }
  }

  const authorProfileHref = author?.username
    ? `/comunidade/perfil?u=${encodeURIComponent(author.username)}`
    : `/comunidade/perfil?id=${encodeURIComponent(project.user_id)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="codit-project-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 px-0 pb-0 pt-[max(0.75rem,var(--codit-safe-top))] sm:items-center sm:p-4"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0"
      />

      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm sm:rounded-lg"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-[var(--border-strong)] sm:hidden"
        />
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] p-4 sm:p-5">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                {SANDBOX_LANGUAGE_LABELS[project.primary_language]}
              </span>
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {t(SANDBOX_VISIBILITY_LABEL_KEYS[project.visibility])}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {t("publicProfile.updatedOn")} {formatDatePtBr(project.updated_at)}
              </span>
            </div>

            <h2
              id="codit-project-modal-title"
              className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)] sm:text-xl"
            >
              {project.title}
            </h2>

            <Link
              href={authorProfileHref}
              onClick={onClose}
              className="inline-flex items-center gap-2 py-0.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <UserAvatar
                name={author?.full_name ?? "Estudante Codit"}
                username={author?.username}
                avatarUrl={author?.avatar_url}
                avatarPath={author?.avatar_path}
                size="sm"
              />
              <span className="flex flex-wrap items-baseline gap-1.5">
                <strong className="font-medium text-[var(--text-primary)]">
                  {author?.full_name ?? t("community.studentFallback")}
                </strong>
                {author?.username ? (
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    @{author.username}
                  </span>
                ) : null}
              </span>
            </Link>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("projectViewer.closeProjectView")}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            {t("common.close")}
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 pt-4 pb-[calc(1rem+var(--codit-safe-bottom))] sm:px-5 sm:pt-5 sm:pb-[calc(1.25rem+var(--codit-safe-bottom))]">
          {project.description ? (
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {project.description}
            </p>
          ) : null}

          {/* Barra de ações em font-mono text-xs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border-subtle)] py-2.5 font-mono text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleToggleLike()}
                disabled={togglingLike || !isOnline}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60 ${
                  likedByViewer
                    ? "text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span aria-hidden="true">{likedByViewer ? "♥" : "♡"}</span>
                <span>
                  {likedByViewer ? t("projectViewer.liked") : t("projectViewer.like")} ({likesCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex min-h-8 items-center justify-center rounded-md px-2 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                {copyFeedback ?? t("classroom.copyCode")}
              </button>

              {isPubliclyLinkableVisibility(project.visibility) ? (
                <CopyPublicLinkButton projectId={project.id} />
              ) : null}

              {viewerId && viewerId !== project.user_id ? (
                <button
                  type="button"
                  onClick={() => setReportModalOpen(true)}
                  disabled={!isOnline}
                  className="inline-flex min-h-8 items-center justify-center rounded-md px-2 py-1 font-mono text-xs text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10 disabled:opacity-60"
                >
                  {t("chat.action.report")}
                </button>
              ) : null}
            </div>

            {viewerId && viewerId !== project.user_id ? (
              <button
                type="button"
                onClick={() => void handleCloneProject()}
                disabled={cloning || !isOnline}
                className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1 font-mono text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                {cloning ? t("studioPlus.publicPage.cloning") : t("community.clone")}
              </button>
            ) : null}
          </div>

          {actionError ? (
            <p
              role="alert"
              className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              {actionError}
            </p>
          ) : null}

          {clonedProject ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)]"
            >
              <span>
                {t("projectViewer.privateCopy")}{" "}
                <strong className="font-semibold">{clonedProject.title}</strong>{" "}
                {t("projectViewer.savedToYourMiniProjects")}
              </span>
              <Link
                href="/projetos"
                onClick={onClose}
                className="text-xs font-medium text-[var(--accent-primary)] underline"
              >
                {t("projectViewer.openInMyProjects")}
              </Link>
            </div>
          ) : null}

          {/* Código-fonte e Prévia isolada */}
          <div className="space-y-3">
            {canPreviewHtml ? (
              <div
                role="tablist"
                aria-label={t("projectViewer.projectViewMode")}
                className="inline-flex gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "code"}
                  onClick={() => setViewMode("code")}
                  className={`min-h-8 rounded-md px-3 py-1 font-mono text-xs font-medium transition-colors ${
                    viewMode === "code"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("projectViewer.sourceCode")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "preview"}
                  onClick={() => setViewMode("preview")}
                  className={`min-h-8 rounded-md px-3 py-1 font-mono text-xs font-medium transition-colors ${
                    viewMode === "preview"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("projectViewer.isolatedPreview")}
                </button>
              </div>
            ) : null}

            {canPreviewHtml && viewMode === "preview" ? (
              <div className="space-y-2">
                <ProjectHtmlPreview title={project.title} sourceCode={project.source_code} />
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("projectViewer.thePreviewRunsIsolatedInYour")}
                </p>
              </div>
            ) : (
              <pre className="max-h-80 overflow-auto rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                <code>{project.source_code || t("projectViewer.noSourceCodeYet")}</code>
              </pre>
            )}
          </div>

          {/* Comentários */}
          <section
            aria-labelledby="codit-project-comments-title"
            className="space-y-3 border-t border-[var(--border-subtle)] pt-4"
          >
            <h3
              id="codit-project-comments-title"
              className="font-mono text-xs font-medium text-[var(--text-muted)]"
            >
              {t("projectViewer.comments")} ({loadingComments ? "..." : comments.length})
            </h3>

            {commentsError ? (
              <p
                role="alert"
                className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                {commentsError}
              </p>
            ) : null}

            {viewerId ? (
              <form
                onSubmit={(event) => void handleSubmitComment(event)}
                className="space-y-2"
              >
                <label
                  htmlFor="codit-project-comment-input"
                  className="sr-only"
                >
                  {t("projectViewer.addAComment")}
                </label>
                <textarea
                  id="codit-project-comment-input"
                  rows={2}
                  maxLength={500}
                  value={commentInput}
                  onChange={(event) => setCommentInput(event.target.value)}
                  placeholder={t("projectViewer.leaveConstructiveFeedbackOrPraiseAbout")}
                  className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    {commentInput.trim().length}/500 caracteres
                  </span>
                  <button
                    type="submit"
                    disabled={
                      submittingComment ||
                      !isOnline ||
                      commentInput.trim().length === 0
                    }
                    className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submittingComment ? t("classroom.lessons.saving") : t("projectViewer.comment")}
                  </button>
                </div>
              </form>
            ) : (
              <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                <Link
                  href="/auth"
                  onClick={onClose}
                  className="font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {t("projectViewer.signIn")}
                </Link>{" "}
                {t("projectViewer.toLikeCommentOnOrClone")}
              </p>
            )}

            {loadingComments ? (
              <p className="py-3 font-mono text-xs text-[var(--text-secondary)]">
                {t("projectViewer.loadingComments")}
              </p>
            ) : comments.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3.5 py-4 text-center text-xs text-[var(--text-secondary)]">
                {t("projectViewer.noCommentsOnThisProjectYet")}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {comments.map((entry) => {
                  const canDelete =
                    Boolean(viewerId) &&
                    (entry.comment.user_id === viewerId ||
                      project.user_id === viewerId);
                  const commenterHref = entry.author?.username
                    ? `/comunidade/perfil?u=${encodeURIComponent(entry.author.username)}`
                    : `/comunidade/perfil?id=${encodeURIComponent(entry.comment.user_id)}`;

                  return (
                    <li
                      key={entry.comment.id}
                      className="py-3 transition-colors hover:bg-[var(--bg-elevated)]/30"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={commenterHref}
                          onClick={onClose}
                          className="flex min-w-0 items-center gap-2 text-xs"
                        >
                          <UserAvatar
                            name={entry.author?.full_name ?? "Estudante Codit"}
                            username={entry.author?.username}
                            avatarUrl={entry.author?.avatar_url}
                            avatarPath={entry.author?.avatar_path}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[var(--text-primary)] hover:underline">
                              {entry.author?.full_name ?? t("community.studentFallback")}
                            </p>
                            <p className="font-mono text-xs text-[var(--text-muted)]">
                              {entry.author?.username
                                ? `@${entry.author.username} · `
                                : ""}
                              {formatDatePtBr(entry.comment.created_at)}
                            </p>
                          </div>
                        </Link>

                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleDeleteComment(entry.comment.id)
                            }
                            disabled={deletingCommentId === entry.comment.id}
                            className="shrink-0 rounded-md px-2 py-1 font-mono text-xs text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10 disabled:opacity-60"
                          >
                            {deletingCommentId === entry.comment.id
                              ? t("privacyConsent.deleting")
                              : t("studio.files.delete")}
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                        {entry.comment.content}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {viewerId && reportModalOpen ? (
        <ReportBlockModal
          isOpen={reportModalOpen}
          viewerId={viewerId}
          targetType="project"
          targetId={project.id}
          targetLabel={project.title}
          blockUserId={project.user_id}
          isOnline={isOnline}
          onClose={() => setReportModalOpen(false)}
        />
      ) : null}
    </div>
  );
}

"use client";

import type {
  SandboxProjectRow,
  SandboxProjectVersionRow,
} from "@/lib/supabase/database.types";
import { Fragment, useMemo } from "react";
import { findHunkStarts, type computeProjectVersionDiff } from "@/modules/sandbox/sandbox-diff";
import { formatVersionTimestamp } from "@/components/account/project-studio/project-studio-types";
import { useI18n } from "@/modules/i18n/i18n-provider";

type ProjectFileDiff = ReturnType<typeof computeProjectVersionDiff>[number];

interface ProjectStudioVersionsDrawerProps {
  editingProject: SandboxProjectRow;
  versions: SandboxProjectVersionRow[];
  loadingVersions: boolean;
  restoringVersionId: string | null;
  comparingSnapshot: SandboxProjectVersionRow | null;
  versionDiffFiles: ProjectFileDiff[];
  diffFileIndex: number;
  isSaving: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onCancelCompare: () => void;
  onSelectDiffFileIndex: (index: number) => void;
  onOpenVersionDiff: (snapshot: SandboxProjectVersionRow) => void;
  onRestoreVersion: (snapshot: SandboxProjectVersionRow) => void;
  onTakeHunk: (fileDiff: ProjectFileDiff, hunkStart: number) => void;
}

export function ProjectStudioVersionsDrawer({
  editingProject,
  versions,
  loadingVersions,
  restoringVersionId,
  comparingSnapshot,
  versionDiffFiles,
  diffFileIndex,
  isSaving,
  onRefresh,
  onClose,
  onCancelCompare,
  onSelectDiffFileIndex,
  onOpenVersionDiff,
  onRestoreVersion,
  onTakeHunk,
}: ProjectStudioVersionsDrawerProps) {
  const { t } = useI18n();
  const activeDiff = versionDiffFiles[diffFileIndex] ?? versionDiffFiles[0];
  const hunkStarts = useMemo(() => new Set(findHunkStarts(activeDiff?.lines ?? [])), [activeDiff]);

  return (
    <aside
      aria-label={t("projectStudioVersions.projectVersionHistory")}
      className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-mono text-xs font-medium text-[var(--text-primary)]">
            {comparingSnapshot
              ? t("studio.versions.compare", {
                  current: editingProject.version,
                  version: comparingSnapshot.version,
                })
              : t("studio.history.full")}
          </h3>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {comparingSnapshot
              ? t("projectStudioVersions.reviewTheChangesLineByLine")
              : t("projectStudioVersions.compareAnySnapshotWithTheCurrent")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {comparingSnapshot ? (
            <button
              type="button"
              onClick={onCancelCompare}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {t("projectStudioVersions.backToTheList")}
            </button>
          ) : (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loadingVersions}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              {loadingVersions ? t("community.refreshing") : t("community.refresh")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t("auth.hidePassword")}
          </button>
        </div>
      </div>

      {comparingSnapshot ? (
        <div className="mt-2.5 space-y-2">
          {versionDiffFiles.length > 1 ? (
            <div
              role="tablist"
              aria-label={t("projectStudioVersions.comparedFiles")}
              className="flex flex-wrap items-center gap-1"
            >
              {versionDiffFiles.map((fileDiff, index) => {
                const active = index === diffFileIndex;
                return (
                  <button
                    key={fileDiff.fileName}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onSelectDiffFileIndex(index)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                      active
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span>{fileDiff.fileName}</span>
                    {fileDiff.hasChanges ? (
                      <span className="text-[11px]">
                        <span className="text-[var(--status-success)]">
                          +{fileDiff.added}
                        </span>{" "}
                        <span className="text-[var(--status-error)]">
                          -{fileDiff.removed}
                        </span>
                      </span>
                    ) : (
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {t("studio.versions.same")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeDiff ? (
            <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 font-mono text-[11px]">
                <span className="text-[var(--text-primary)]">
                  {activeDiff.fileName}
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[var(--status-success)]">
                    +{activeDiff.added} {t("projectStudioVersions.lineS")}
                  </span>
                  <span className="text-[var(--status-error)]">
                    -{activeDiff.removed} {t("projectStudioVersions.lineS")}
                  </span>
                </span>
              </div>

              {!activeDiff.hasChanges ? (
                <p className="px-3 py-4 text-center font-mono text-xs text-[var(--text-muted)]">
                  {t("projectStudioVersions.noDifferencesInThisFileFrom")}
                </p>
              ) : (
                <div className="max-h-52 overflow-auto font-mono text-[11.5px] leading-5">
                  {activeDiff.lines.map((line, idx) => {
                    const rowClass =
                      line.type === "added"
                        ? "bg-[var(--status-success)]/15 text-[var(--status-success)]"
                        : line.type === "removed"
                          ? "bg-[var(--status-error)]/15 text-[var(--status-error)]"
                          : "text-[var(--text-secondary)]";
                    const marker =
                      line.type === "added"
                        ? "+"
                        : line.type === "removed"
                          ? "-"
                          : " ";
                    return (
                      <Fragment key={`${idx}-${line.type}`}>
                      {hunkStarts.has(idx) && activeDiff.unchanged > 0 ? (
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => onTakeHunk(activeDiff, idx)}
                          className="sticky left-0 my-0.5 flex min-h-7 items-center rounded-md px-2 font-sans text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                        >
                          {t("studio.versions.takePart", { version: comparingSnapshot.version })}
                        </button>
                      ) : null}
                      <div className={`flex whitespace-pre px-2 ${rowClass}`}>
                        <span className="w-8 shrink-0 select-none pr-2 text-right text-[11px] text-[var(--text-muted)]">
                          {line.oldLineNumber ?? ""}
                        </span>
                        <span className="w-8 shrink-0 select-none pr-2 text-right text-[11px] text-[var(--text-muted)]">
                          {line.newLineNumber ?? ""}
                        </span>
                        <span className="w-4 shrink-0 select-none font-bold">
                          {marker}
                        </span>
                        <span className="min-w-0 flex-1">{line.content}</span>
                      </div>
                      </Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t("projectStudioVersions.snapshotFrom")}{" "}
              {formatVersionTimestamp(comparingSnapshot.created_at)} ·{" "}
              {comparingSnapshot.summary || comparingSnapshot.title}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCancelCompare}
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={
                  restoringVersionId === comparingSnapshot.id || isSaving
                }
                onClick={() => onRestoreVersion(comparingSnapshot)}
                className="rounded-md bg-[var(--accent-primary)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {restoringVersionId === comparingSnapshot.id
                  ? t("projectStudioVersions.restoring")
                  : t("projectStudioVersions.confirmRestoreVversion", { version: comparingSnapshot.version })}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 max-h-40 overflow-y-auto">
          {loadingVersions ? (
            <p className="py-2 text-xs text-[var(--text-secondary)]">
              {t("projectStudioVersions.loadingSavedSnapshots")}
            </p>
          ) : versions.length === 0 ? (
            <p className="py-2 text-xs text-[var(--text-secondary)]">
              {t("projectStudioVersions.noEarlierSnapshotsYetEachSave")}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {versions.map((snapshot) => {
                const isCurrent = snapshot.version === editingProject.version;
                return (
                  <li
                    key={snapshot.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          v{snapshot.version}
                        </span>
                        {isCurrent ? (
                          <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent-primary)]">
                            {t("studio.versions.current")}
                          </span>
                        ) : null}
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {formatVersionTimestamp(snapshot.created_at)}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-[var(--text-secondary)]">
                        {snapshot.summary || snapshot.title} ·{" "}
                        <span className="font-mono">
                          {t("studio.versions.chars", { count: snapshot.source_code.length })}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        isCurrent ||
                        restoringVersionId === snapshot.id ||
                        isSaving
                      }
                      onClick={() => onOpenVersionDiff(snapshot)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("projectStudioVersions.compareAndRestore")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </aside>
  );
}

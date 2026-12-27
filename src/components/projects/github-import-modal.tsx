"use client";

import { readScreenLocale } from "@/modules/i18n/i18n-service";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { GitHubMark } from "@/components/account/professional-profile-panel";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { SandboxProjectRow } from "@/lib/supabase/database.types";
import {
  SKIP_REASON_LABELS,
  buildImportCandidates,
  listRootFolderOptions,
  suggestInitialSelection,
  summarizeSelection,
} from "@/modules/github/github-import";
import {
  getGitHubFiles,
  getGitHubStatus,
  getGitHubTree,
  linkProjectToGitHub,
  listGitHubBranches,
  listGitHubRepos,
  type GitHubRepoSummary,
  type GitHubStatus,
  type GitHubTree,
} from "@/modules/github/github-service";
import { importProjectFromEntries } from "@/modules/sandbox/sandbox-files";
import { SANDBOX_FILE_LIMITS } from "@/modules/sandbox/sandbox-files-config";
import { createSandboxProject } from "@/modules/sandbox/sandbox-project-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

const INPUT_CLASS =
  "min-h-10 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none";
const PRIMARY_BUTTON =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-60";

function formatKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(readScreenLocale())} KB`;
}

export function GitHubImportModal({
  userId,
  isOnline,
  onClose,
  onImported,
}: {
  userId: string;
  isOnline: boolean;
  onClose: () => void;
  onImported: (project: SandboxProjectRow) => void;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useDialogA11y({ open: true, containerRef, onClose, initialFocusRef: searchRef });

  const [status, setStatus] = useState<GitHubStatus | null | undefined>(undefined);
  const [repos, setRepos] = useState<GitHubRepoSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [repo, setRepo] = useState<GitHubRepoSummary | null>(null);
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState("");
  const [tree, setTree] = useState<GitHubTree | null>(null);
  const [rootPath, setRootPath] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const client = getSupabaseClient();
      if (!client) {
        setStatus(null);
        return;
      }
      try {
        const nextStatus = await getGitHubStatus(client);
        if (cancelled) return;
        setStatus(nextStatus);
        if (!nextStatus.connected) return;
        const all: GitHubRepoSummary[] = [];
        for (let page = 1; page <= 4; page += 1) {
          const result = await listGitHubRepos(page, client);
          all.push(...result.repos);
          if (!result.hasMore) break;
        }
        if (!cancelled) setRepos(all);
      } catch (err) {
        if (!cancelled) {
          setStatus((current) => current ?? null);
          setRepos([]);
          setError(err instanceof Error ? err.message : null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const visibleRepos = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = repos ?? [];
    return needle
      ? list.filter((item) => item.fullName.toLowerCase().includes(needle))
      : list;
  }, [repos, query]);

  const candidates = useMemo(
    () => (tree ? buildImportCandidates(tree.entries, rootPath) : []),
    [tree, rootPath],
  );
  const rootOptions = useMemo(
    () => (tree ? listRootFolderOptions(tree.entries) : []),
    [tree],
  );
  const summary = summarizeSelection(candidates, selected);

  async function loadTree(target: GitHubRepoSummary, targetBranch: string) {
    setLoading(t("githubImport.readingTheRepositoryFiles"));
    setError(null);
    try {
      const nextTree = await getGitHubTree(target.fullName, targetBranch);
      setTree(nextTree);
      setRootPath("");
      setSelected(new Set(suggestInitialSelection(buildImportCandidates(nextTree.entries, ""))));
    } catch (err) {
      setTree(null);
      setError(err instanceof Error ? err.message : null);
    } finally {
      setLoading(null);
    }
  }

  async function chooseRepo(target: GitHubRepoSummary) {
    setRepo(target);
    setTitle(target.name.slice(0, 120));
    setBranch(target.defaultBranch);
    setBranches([target.defaultBranch]);
    setTree(null);
    void listGitHubBranches(target.fullName)
      .then((names) => setBranches(names.length > 0 ? names : [target.defaultBranch]))
      .catch(() => undefined);
    await loadTree(target, target.defaultBranch);
  }

  function changeRoot(nextRoot: string) {
    setRootPath(nextRoot);
    if (tree) {
      setSelected(
        new Set(suggestInitialSelection(buildImportCandidates(tree.entries, nextRoot))),
      );
    }
  }

  function toggle(path: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  async function handleImport() {
    if (!repo || !tree) return;
    const client = getSupabaseClient();
    if (!client) return;
    setLoading(t("githubImport.importingFiles"));
    setError(null);
    try {
      const chosen = candidates.filter(
        (candidate) => candidate.eligible && selected.has(candidate.repoPath),
      );
      const result = await getGitHubFiles(
        repo.fullName,
        tree.commitSha,
        chosen.map((candidate) => candidate.repoPath),
        client,
      );
      const byRepoPath = new Map(chosen.map((c) => [c.repoPath, c.projectPath]));
      const imported = importProjectFromEntries(
        result.files.map((file) => ({
          name: byRepoPath.get(file.path) ?? file.path,
          content: file.content,
        })),
        { replaceAllFiles: true },
      );
      const project = await createSandboxProject(
        userId,
        {
          title: title.trim() || repo.name,
          description: repo.description?.slice(0, 500) ?? null,
          primaryLanguage: imported.language,
          sourceCode: imported.sourceCode,
          files: imported.files,
          entryFile: imported.entryFile,
          visibility: "private",
          repositoryUrl: repo.htmlUrl,
        },
        client,
      );
      await linkProjectToGitHub(
        {
          projectId: project.id,
          repo: repo.fullName,
          branch,
          commitSha: tree.commitSha,
          rootPath,
        },
        client,
      );
      onImported(project);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("githubImport.couldNotImportTheRepository"),
      );
    } finally {
      setLoading(null);
    }
  }

  const canImport =
    Boolean(repo && tree) &&
    summary.files > 0 &&
    !summary.overFileLimit &&
    !summary.overSizeLimit &&
    loading === null &&
    isOnline;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && loading === null) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-import-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 text-[var(--text-primary)]">
              <GitHubMark size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="github-import-title" className="text-base font-semibold">
                {repo ? repo.fullName : t("projects.importFromGithub")}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {repo
                  ? t("githubImport.pickUpToMaxFilesThe", { max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT })
                  : t("githubImport.pickARepositoryToOpenIn")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading !== null}
            aria-label={t("githubImport.closeGithubImport")}
            className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {status === undefined ? (
            <p role="status" className="text-sm text-[var(--text-muted)]">
              {t("githubImport.checkingTheGithubConnection")}
            </p>
          ) : status === null ? (
            <p className="text-sm text-[var(--text-secondary)]">
              {t("githubImport.theGithubIntegrationIsUnavailableRight")}
            </p>
          ) : !status.connected ? (
            <div className="space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">
                {t("githubImport.connectYourGithubAccountUnderProfessional")}
              </p>
              <Link href="/conta#portfolio" className={PRIMARY_BUTTON}>
                {t("professionalProfile.connectGithub")}
              </Link>
            </div>
          ) : !repo ? (
            <div className="space-y-2">
              <label htmlFor="github-import-search" className="sr-only">
                {t("githubImport.searchRepository")}
              </label>
              <input
                ref={searchRef}
                id="github-import-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("githubImport.searchRepository")}
                className={INPUT_CLASS}
              />
              {repos === null ? (
                <p role="status" className="py-3 text-xs text-[var(--text-muted)]">
                  {t("githubImport.loadingRepositories")}
                </p>
              ) : visibleRepos.length === 0 ? (
                <p className="py-3 text-xs text-[var(--text-secondary)]">
                  {query ? t("githubImport.noRepositoryWithThatName") : t("githubImport.noRepositoriesFound")}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-subtle)]">
                  {visibleRepos.map((item) => (
                    <li key={item.fullName}>
                      <button
                        type="button"
                        onClick={() => void chooseRepo(item)}
                        className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-elevated)] focus-visible:bg-[var(--bg-elevated)] focus-visible:outline-none"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {item.fullName}
                          </span>
                          {item.description ? (
                            <span className="block truncate text-xs text-[var(--text-secondary)]">
                              {item.description}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                          {[
                            item.private ? "privado" : null,
                            item.canPush ? null : "somente leitura",
                            item.language,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="github-import-branch" className="text-xs font-medium text-[var(--text-secondary)]">
                    Branch
                  </label>
                  <select
                    id="github-import-branch"
                    value={branch}
                    disabled={loading !== null}
                    onChange={(event) => {
                      setBranch(event.target.value);
                      void loadTree(repo, event.target.value);
                    }}
                    className={INPUT_CLASS}
                  >
                    {branches.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="github-import-root" className="text-xs font-medium text-[var(--text-secondary)]">
                    {t("githubImport.rootFolder")}
                  </label>
                  <select
                    id="github-import-root"
                    value={rootPath}
                    disabled={!tree || loading !== null}
                    onChange={(event) => changeRoot(event.target.value)}
                    className={INPUT_CLASS}
                  >
                    <option value="">{t("githubImport.repositoryRoot")}</option>
                    {rootOptions.map((folder) => (
                      <option key={folder} value={folder}>
                        {folder}/
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="github-import-title-input" className="text-xs font-medium text-[var(--text-secondary)]">
                    {t("githubImport.titleOnCodit")}
                  </label>
                  <input
                    id="github-import-title-input"
                    value={title}
                    maxLength={120}
                    onChange={(event) => setTitle(event.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              {tree?.truncated ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("githubImport.theRepositoryIsLargeAndThe")}
                </p>
              ) : null}

              {tree ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className={summary.overFileLimit ? "text-[var(--status-error)]" : "text-[var(--text-secondary)]"}>
                      {summary.files}/{SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT} arquivos
                    </span>
                    <span className={summary.overSizeLimit ? "text-[var(--status-error)]" : "text-[var(--text-muted)]"}>
                      {formatKb(summary.bytes)} de {formatKb(SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS)}
                    </span>
                  </div>
                  {candidates.length === 0 ? (
                    <p className="py-3 text-xs text-[var(--text-secondary)]">
                      {t("githubImport.noFilesInThisFolder")}
                    </p>
                  ) : (
                    <ul className="max-h-[42vh] divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-md border border-[var(--border-subtle)]">
                      {candidates.map((candidate) => (
                        <li key={candidate.repoPath}>
                          <label
                            className={`flex items-center gap-3 px-3 py-2 ${candidate.eligible ? "cursor-pointer hover:bg-[var(--bg-elevated)]" : "cursor-not-allowed opacity-55"}`}
                          >
                            <input
                              type="checkbox"
                              checked={candidate.eligible && selected.has(candidate.repoPath)}
                              disabled={!candidate.eligible || loading !== null}
                              onChange={() => toggle(candidate.repoPath)}
                              className="size-4 accent-[var(--accent-primary)]"
                            />
                            <span className="min-w-0 flex-1 truncate font-mono text-xs">
                              {candidate.projectPath}
                            </span>
                            <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                              {candidate.reason
                                ? SKIP_REASON_LABELS[candidate.reason]
                                : formatKb(candidate.size)}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {loading ? (
            <p role="status" className="text-xs text-[var(--text-muted)]">
              {loading}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-[var(--status-error)]">
              {error}
            </p>
          ) : null}
        </div>

        {repo ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
            <button
              type="button"
              onClick={() => {
                setRepo(null);
                setTree(null);
                setError(null);
              }}
              disabled={loading !== null}
              className={SECONDARY_BUTTON}
            >
              {t("githubImport.changeRepository")}
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!canImport}
              className={PRIMARY_BUTTON}
            >
              {t("studio.import.label")} {summary.files} {summary.files === 1 ? "arquivo" : "arquivos"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

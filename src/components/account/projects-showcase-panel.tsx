"use client";

import { useMemo, useState } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { LanguageBadge, LanguageIcon } from "@/components/sandbox/language-icon";
import type {
  SandboxLanguage,
  SandboxProjectRow,
  SandboxVisibility,
} from "@/lib/supabase/database.types";
import {
  computeLanguageBreakdown,
  getLanguageMeta,
} from "@/modules/sandbox/language-catalog";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";

interface ProjectsShowcasePanelProps {
  projects: readonly SandboxProjectRow[];
  isLoading: boolean;
  isOnline: boolean;
  error: string | null;
  message: string | null;
  deletingProjectId: string | null;
  pinningProjectId: string | null;
  duplicatingProjectId: string | null;
  hideTopHeader?: boolean;
  onCreateNew: (language?: SandboxLanguage) => void;
  onOpenProject: (project: SandboxProjectRow) => void;
  onTogglePin: (project: SandboxProjectRow) => Promise<void>;
  onDuplicateProject: (project: SandboxProjectRow) => Promise<void>;
  onDeleteProject: (project: SandboxProjectRow) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const VISIBILITY_LABELS: Record<SandboxVisibility, TranslationKey> = {
  private: "projectsShowcase.private",
  friends: "community.feed.friendsOnly",
  unlisted: "projectsShowcase.unlisted",
  public_portfolio: "projectsShowcase.publicPortfolio",
};

const QUICK_STARTER_LANGUAGES: readonly SandboxLanguage[] = [
  "html_css_js",
  "python",
  "javascript",
];

function formatDatePtBr(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    return translateForScreen("projectsShowcase.now");
  }
  return new Intl.DateTimeFormat(readScreenLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(parsed);
}

function getCodeExcerpt(sourceCode: string): string {
  const lines = sourceCode.split(/\r?\n/).slice(0, 4);
  return lines.join("\n").trim() || translateForScreen("projectsShowcase.noCodeSavedYet");
}

function toSafeUrl(rawUrl: string | null): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function ProjectsShowcasePanel({
  projects,
  isLoading,
  isOnline,
  error,
  message,
  deletingProjectId,
  pinningProjectId,
  duplicatingProjectId,
  hideTopHeader = false,
  onCreateNew,
  onOpenProject,
  onTogglePin,
  onDuplicateProject,
  onDeleteProject,
  onRefresh,
}: ProjectsShowcasePanelProps) {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState<SandboxLanguage | "all">(
    "all",
  );
  const [visibilityFilter, setVisibilityFilter] = useState<
    SandboxVisibility | "all"
  >("all");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const languageCounts = useMemo(
    () => computeLanguageBreakdown(projects),
    [projects],
  );

  const filteredProjects = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return projects.filter((project) => {
      if (
        languageFilter !== "all" &&
        project.primary_language !== languageFilter
      ) {
        return false;
      }
      if (
        visibilityFilter !== "all" &&
        project.visibility !== visibilityFilter
      ) {
        return false;
      }
      if (!normalizedQuery) {
        return true;
      }

      const meta = getLanguageMeta(project.primary_language);
      const searchable = [
        project.title,
        project.description ?? "",
        meta.label,
        meta.shortLabel,
        ...project.tags,
      ]
        .join(" ")
        .toLowerCase();

      return searchable.includes(normalizedQuery);
    });
  }, [languageFilter, projects, searchQuery, visibilityFilter]);

  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    languageFilter !== "all" ||
    visibilityFilter !== "all";

  return (
    <section
      aria-labelledby="projects-section-title"
      className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
    >
      {/* Cabeçalho e ações */}
      {!hideTopHeader ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <h2
              id="projects-section-title"
              className="font-display text-lg font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
            >
              {t("profileHero.myProjects")} ({projects.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
              {t("projectsShowcase.createRunInTheIsolatedSandbox")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={isLoading || !isOnline}
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              {isLoading ? t("community.refreshing") : t("community.refresh")}
            </button>

            <button
              type="button"
              onClick={() => onCreateNew()}
              className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] sm:text-sm"
            >
              {t("projects.newProject")}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <h2
            id="projects-section-title"
            className="font-display text-base font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
          >
            {t("projectsShowcase.allProjects")} ({projects.length})
          </h2>
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            {t("projectsShowcase.clickToOpenInTheEditor")}
          </span>
        </div>
      )}

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3 py-2 text-xs font-medium text-[var(--text-primary)]"
        >
          {error}
        </p>
      ) : null}

      {message ? (
        <p
          role="status"
          className="rounded-md border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3 py-2 text-xs font-medium text-[var(--text-primary)]"
        >
          {message}
        </p>
      ) : null}

      {/* Barra de busca e filtros */}
      {projects.length > 0 ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_200px]">
            <input
              type="search"
              aria-label={t("projectsShowcase.searchProjects")}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("projectsShowcase.searchByTitleDescriptionLanguageOr")}
              className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />

            <select
              aria-label={t("projectsShowcase.filterByVisibility")}
              value={visibilityFilter}
              onChange={(event) =>
                setVisibilityFilter(
                  event.target.value as SandboxVisibility | "all",
                )
              }
              className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
            >
              <option value="all">{t("projectsShowcase.anyVisibility")}</option>
              <option value="private">{t("projectsShowcase.private")}</option>
              <option value="friends">{t("community.feed.friendsOnly")}</option>
              <option value="unlisted">{t("projectsShowcase.unlisted")}</option>
              <option value="public_portfolio">{t("projectsShowcase.publicPortfolio")}</option>
            </select>
          </div>

          {languageCounts.length > 0 ? (
            <div className="codit-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
              <button
                type="button"
                onClick={() => setLanguageFilter("all")}
                className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                  languageFilter === "all"
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{t("admin.reports.status.all")} ({projects.length})</span>
              </button>

              {languageCounts.map((item) => {
                const selected = languageFilter === item.language;
                return (
                  <button
                    key={item.language}
                    type="button"
                    onClick={() =>
                      setLanguageFilter(selected ? "all" : item.language)
                    }
                    className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                      selected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <LanguageIcon language={item.language} size={13} />
                    <span>{item.meta.label}</span>
                    <span className="opacity-75">({item.count})</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Lista / Grade */}
      {isLoading && projects.length === 0 ? (
        <div className="space-y-3 py-10 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
          <p className="text-sm text-[var(--text-secondary)]">
            {t("projectsShowcase.loadingYourSavedProjects")}
          </p>
        </div>
      ) : projects.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center sm:p-8">
          <OctopyBadge
            size={52}
            variant="coding"
            decorative={false}
            className="rounded-md"
          />
          <div className="max-w-md space-y-1.5">
            <h3 className="font-display text-base font-medium text-[var(--text-primary)]">
              {t("projectsShowcase.yourProjectSpaceIsReady")}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
              {t("projectsShowcase.pickAStartingPointBelowTo")}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {QUICK_STARTER_LANGUAGES.map((lang) => {
              const meta = getLanguageMeta(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onCreateNew(lang)}
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <LanguageIcon language={lang} size={15} />
                  <span>{meta.fileName}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {t("community.empty.filteredTitle")}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setLanguageFilter("all");
                setVisibilityFilter("all");
              }}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {t("community.empty.clearFilters")}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredProjects.map((project) => {
            const meta = getLanguageMeta(project.primary_language);
            const repoHref = toSafeUrl(project.repository_url);
            const liveHref = toSafeUrl(project.live_url);
            const confirmingDelete = confirmDeleteId === project.id;
            const menuOpen = openMenuId === project.id;

            return (
              <article
                key={project.id}
                className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border bg-[var(--bg-canvas)] transition-colors ${
                  project.is_pinned
                    ? "border-[var(--accent-primary)]/50"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="min-w-0 space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <LanguageBadge
                        language={project.primary_language}
                        size="xs"
                      />
                      <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {t(VISIBILITY_LABELS[project.visibility])}
                      </span>
                      <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)]">
                        v{project.version}
                      </span>
                    </div>

                    {project.is_pinned ? (
                      <span className="font-mono text-[11px] text-[var(--accent-primary)]">
                        fixado
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h3 className="text-base font-medium text-[var(--text-primary)]">
                      {project.title}
                    </h3>
                    {project.description ? (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                        {project.description}
                      </p>
                    ) : null}
                  </div>

                  {/* Mini bloco de código em --bg-code */}
                  <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)]">
                    <div className="flex h-8 items-center justify-between border-b border-[var(--border-subtle)] px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      <span className="truncate text-[var(--text-primary)]">
                        {meta.fileName}
                      </span>
                      <span className="shrink-0">
                        {project.source_code.length.toLocaleString(readScreenLocale())}{" "}
                        chars
                      </span>
                    </div>
                    <pre className="max-h-24 overflow-hidden px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]">
                      <code>{getCodeExcerpt(project.source_code)}</code>
                    </pre>
                  </div>

                  {project.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {project.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {repoHref || liveHref ? (
                    <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                      {repoHref ? (
                        <a
                          href={repoHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          {t("projectsShowcase.repository")}
                        </a>
                      ) : null}
                      {liveHref ? (
                        <a
                          href={liveHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          {t("projectsShowcase.liveDemo")}
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5">
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {formatDatePtBr(project.updated_at)}
                  </span>

                  <div className="relative flex flex-wrap items-center gap-1.5">
                    {confirmingDelete ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingProjectId === project.id}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteProject(project);
                          }}
                          className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--status-error)] px-2.5 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                        >
                          {deletingProjectId === project.id
                            ? t("privacyConsent.deleting")
                            : t("privacyConsent.deleteConfirmButton")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                        >
                          {t("common.cancel")}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenProject(project)}
                          className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                        >
                          {meta.supportsLivePreview ? t("projectsShowcase.openEditor") : t("classroom.lessons.edit")}
                        </button>
                        <button
                          type="button"
                          aria-expanded={menuOpen}
                          aria-label={t("projectsShowcase.moreActionsForTitle", { title: project.title })}
                          onClick={() =>
                            setOpenMenuId(menuOpen ? null : project.id)
                          }
                          className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                        >
                          {t("projectsShowcase.actions")}
                        </button>

                        {menuOpen ? (
                          <div
                            role="menu"
                            className="absolute right-0 bottom-full z-20 mb-1.5 w-40 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1 shadow-sm"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              disabled={
                                pinningProjectId === project.id || !isOnline
                              }
                              onClick={() => {
                                setOpenMenuId(null);
                                void onTogglePin(project);
                              }}
                              className="flex w-full items-center px-3 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] disabled:opacity-50"
                            >
                              {pinningProjectId === project.id
                                ? t("community.refreshing")
                                : project.is_pinned
                                  ? t("chat.action.unpin")
                                  : t("projectsShowcase.pinToTop")}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={
                                duplicatingProjectId === project.id || !isOnline
                              }
                              onClick={() => {
                                setOpenMenuId(null);
                                void onDuplicateProject(project);
                              }}
                              className="flex w-full items-center px-3 py-1.5 text-left text-xs text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface)] disabled:opacity-50"
                            >
                              {duplicatingProjectId === project.id
                                ? t("projectsShowcase.duplicating")
                                : t("studio.files.duplicate")}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setConfirmDeleteId(project.id);
                              }}
                              className="flex w-full items-center border-t border-[var(--border-subtle)] px-3 py-1.5 text-left text-xs text-[var(--status-error)] transition-colors hover:bg-[var(--bg-surface)]"
                            >
                              {t("studio.files.delete")}
                            </button>
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

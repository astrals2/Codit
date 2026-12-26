"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { LanguageBadge } from "@/components/sandbox/language-icon";
import { mapFilePathToEditorLanguage } from "@/components/sandbox/sandbox-code-editor";
import { UserAvatar } from "@/components/social/user-avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { SkeletonList } from "@/components/ui/skeleton";
import { importWithRetry } from "@/lib/lazy-import";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { compileProjectFilesToSource, resolveEntryFile } from "@/modules/sandbox/sandbox-files";
import {
  buildPublicProfileHref,
  buildPublicProjectSignupHref,
  parsePublicProjectId,
  selectPublicRunner,
  type PublicProjectView,
} from "@/modules/social/public-project-link";
import {
  getPublicProject,
  publicProjectToCloneSource,
} from "@/modules/social/public-project-service";
import { cloneProjectToMySandbox } from "@/modules/social/social-projects-service";

// CodeMirror e os executores só carregam no navegador (static export).
const SandboxCodeEditor = dynamic(
  () => importWithRetry(() => import("@/components/sandbox/sandbox-code-editor")).then((m) => m.SandboxCodeEditor),
  { ssr: false },
);
const SandboxPreview = dynamic(
  () => importWithRetry(() => import("@/components/sandbox/sandbox-preview")).then((m) => m.SandboxPreview),
  { ssr: false },
);

type LoadState =
  | { phase: "loading" }
  | { phase: "ready"; project: PublicProjectView }
  | { phase: "missing" }
  | { phase: "error"; message: string };

function sortPaths(paths: string[]): string[] {
  return [...paths].sort((a, b) => {
    const depthA = a.split("/").length;
    const depthB = b.split("/").length;
    if (depthA !== depthB) return depthA - depthB;
    return a.localeCompare(b);
  });
}

function PublicFileList({
  paths,
  active,
  onSelect,
  label,
}: {
  paths: string[];
  active: string;
  onSelect: (path: string) => void;
  label: string;
}) {
  return (
    <nav aria-label={label} className="min-w-0">
      <ul className="flex gap-1 overflow-x-auto p-1.5 lg:flex-col lg:overflow-visible">
        {paths.map((path) => {
          const depth = path.split("/").length - 1;
          const name = path.split("/").pop() ?? path;
          const folder = path.split("/").slice(0, -1).join("/");
          const isActive = path === active;
          return (
            <li key={path} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(path)}
                aria-current={isActive ? "true" : undefined}
                title={path}
                style={{ paddingLeft: `${0.625 + depth * 0.75}rem` }}
                className={`flex min-h-11 w-full items-center gap-2 rounded-md pr-2.5 text-left font-mono text-xs transition-colors lg:min-h-9 ${
                  isActive
                    ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="truncate">{name}</span>
                {folder ? (
                  <span className="hidden truncate text-[11px] text-[var(--text-muted)] lg:inline">
                    {folder}/
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PublicProjectBody({ project }: { project: PublicProjectView }) {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const paths = useMemo(() => sortPaths(Object.keys(project.files)), [project.files]);
  const [activeFile, setActiveFile] = useState(() =>
    resolveEntryFile(project.language, project.files, project.entryFile),
  );
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const runner = selectPublicRunner(project.language);
  const compiledSource = useMemo(
    () => compileProjectFilesToSource(project.language, project.files, project.entryFile),
    [project.entryFile, project.files, project.language],
  );
  const isAuthor = Boolean(user && project.author?.id === user.id);

  async function handleClone() {
    if (!user) return;
    const client = getSupabaseClient();
    if (!client) {
      setCloneError(t("studioPlus.publicPage.cloneError"));
      return;
    }
    setCloning(true);
    setCloneError(null);
    try {
      const created = await cloneProjectToMySandbox(
        user.id,
        publicProjectToCloneSource(project),
        client,
      );
      router.push(`/projetos?projeto=${encodeURIComponent(created.id)}`);
    } catch (error) {
      setCloneError(
        error instanceof Error && error.message
          ? error.message
          : t("studioPlus.publicPage.cloneError"),
      );
      setCloning(false);
    }
  }

  const author = project.author;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-10">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <LanguageBadge language={project.language} size="sm" />
            {project.tags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
              >
                #{tag}
              </span>
            ))}
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-balance text-[var(--text-primary)] sm:text-3xl">
            {project.title}
          </h1>
          {author ? (
            <p className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
              <UserAvatar
                name={author.fullName}
                username={author.username}
                avatarUrl={author.avatarUrl}
                avatarPath={author.avatarPath}
                size="sm"
              />
              <span className="min-w-0 truncate">
                {t("studioPlus.publicPage.by")}{" "}
                <span className="font-medium text-[var(--text-primary)]">{author.fullName}</span>
                {author.username ? (
                  <span className="font-mono text-xs text-[var(--text-muted)]"> @{author.username}</span>
                ) : null}
              </span>
            </p>
          ) : null}
          {project.description ? (
            <p className="max-w-[65ch] text-sm leading-relaxed text-pretty text-[var(--text-secondary)]">
              {project.description}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2">
          {isAuthor ? (
            <ButtonLink href={`/projetos?projeto=${encodeURIComponent(project.id)}`} size="lg">
              {t("studioPlus.publicPage.openInStudio")}
            </ButtonLink>
          ) : user ? (
            <Button size="lg" onClick={() => void handleClone()} disabled={cloning}>
              {cloning ? t("studioPlus.publicPage.cloning") : t("studioPlus.publicPage.clone")}
            </Button>
          ) : (
            <ButtonLink href={buildPublicProjectSignupHref(project.id)} size="lg">
              {t("studioPlus.publicPage.clone")}
            </ButtonLink>
          )}
          {author ? (
            <ButtonLink href={buildPublicProfileHref(author)} variant="secondary" size="lg">
              {t("studioPlus.publicPage.viewProfile")}
            </ButtonLink>
          ) : null}
        </div>
      </header>

      {cloneError ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
        >
          {cloneError}
        </p>
      ) : null}

      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section
          aria-label={t("studioPlus.publicPage.codeLabel")}
          className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:grid lg:grid-cols-[180px_minmax(0,1fr)]"
        >
          <div className="border-b border-[var(--border-subtle)] lg:border-r lg:border-b-0">
            <PublicFileList
              paths={paths}
              active={activeFile}
              onSelect={setActiveFile}
              label={t("studioPlus.publicPage.filesLabel")}
            />
          </div>
          <div className="min-w-0 codit-code-surface bg-[var(--bg-code)]">
            <SandboxCodeEditor
              value={project.files[activeFile] ?? ""}
              language={mapFilePathToEditorLanguage(activeFile, project.language)}
              ariaLabel={t("studioPlus.publicPage.editorLabel", { file: activeFile })}
              onChange={() => undefined}
              readOnly
              minHeight="420px"
            />
          </div>
        </section>

        <section
          aria-label={t("studioPlus.publicPage.runLabel")}
          className="flex min-h-[420px] flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          {runner === "open_in_codit" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <p className="font-display text-base font-semibold text-[var(--text-primary)]">
                {t("studioPlus.publicPage.remoteTitle")}
              </p>
              <p className="max-w-[44ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                {t("studioPlus.publicPage.remoteHint")}
              </p>
            </div>
          ) : (
            <SandboxPreview
              embedded
              language={project.language}
              sourceCode={compiledSource}
              projectFiles={project.files}
              entryFile={project.entryFile}
              projectTitle={project.title}
            />
          )}
        </section>
      </div>
    </main>
  );
}

/** Página `/p?id=<uuid>`: ver e rodar um projeto público sem precisar de conta. */
export function PublicProjectPage() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const projectId = parsePublicProjectId(searchParams.toString());
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      await Promise.resolve();
      if (!projectId) {
        if (!cancelled) setState({ phase: "missing" });
        return;
      }
      const client = getSupabaseClient();
      if (!client) {
        if (!cancelled) setState({ phase: "error", message: t("studioPlus.publicPage.loadError") });
        return;
      }
      if (!cancelled) setState({ phase: "loading" });
      try {
        const project = await getPublicProject(projectId, client);
        if (!cancelled) setState(project ? { phase: "ready", project } : { phase: "missing" });
      } catch {
        if (!cancelled) setState({ phase: "error", message: t("studioPlus.publicPage.loadError") });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, t]);

  if (state.phase === "ready") {
    return <PublicProjectBody key={state.project.id} project={state.project} />;
  }

  if (state.phase === "loading") {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <SkeletonList count={3} label={t("studioPlus.publicPage.loading")} />
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col items-center gap-3 px-4 py-16 text-center">
      <h1 className="font-display text-xl font-semibold text-balance text-[var(--text-primary)]">
        {state.phase === "missing"
          ? t("studioPlus.publicPage.missingTitle")
          : t("studioPlus.publicPage.errorTitle")}
      </h1>
      <p className="max-w-[48ch] text-sm leading-relaxed text-[var(--text-secondary)]">
        {state.phase === "missing" ? t("studioPlus.publicPage.missingHint") : state.message}
      </p>
      <Link
        href="/comunidade"
        className="mt-2 inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline"
      >
        {t("studioPlus.publicPage.goCommunity")}
      </Link>
    </main>
  );
}

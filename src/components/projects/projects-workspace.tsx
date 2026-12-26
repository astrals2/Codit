"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ProjectStudioSubmitPayload } from "@/components/account/project-studio-modal";
import { ProjectsShowcasePanel } from "@/components/account/projects-showcase-panel";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { SkeletonList } from "@/components/ui/skeleton";
import { emitAppToast, emitProblemToast } from "@/lib/app-toast";
import { importWithRetry } from "@/lib/lazy-import";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  SandboxLanguage,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import type { SharedProjectListItem } from "@/modules/sandbox/collab/collab-schemas";
import {
  buildCollabProblemDetails,
  listSharedWithMeProjects,
  removeProjectCollaborator,
  respondProjectCollaboratorInvite,
} from "@/modules/sandbox/collab/collab-service";
import {
  computeLanguageBreakdown,
  getLanguageMeta,
} from "@/modules/sandbox/language-catalog";
import { startGuidedProject } from "@/modules/sandbox/guided-project-service";
import { findLinkedProjectId } from "@/modules/sandbox/guided-progress";
import { findGuidedProject } from "@/modules/sandbox/guided-projects";
import { GuidedProjectPicker } from "@/components/projects/guided-project-picker";
import { NewProjectLanguagePicker } from "@/components/projects/new-project-language-picker";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  buildSandboxProblemDetails,
  createSandboxProject,
  listUserSandboxProjects,
  recordSandboxProjectVersion,
  SandboxProjectConflictError,
  softDeleteSandboxProject,
  togglePinSandboxProject,
  updateSandboxProject,
} from "@/modules/sandbox/sandbox-project-service";

const FEATURED_STUDIO_LANGUAGES: readonly SandboxLanguage[] = [
  "html_css_js",
  "python",
  "javascript",
  "typescript",
  "react",
  "sql",
];

function sortProjects(items: SandboxProjectRow[]): SandboxProjectRow[] {
  return [...items].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) {
      return a.is_pinned ? -1 : 1;
    }
    return Date.parse(b.updated_at) - Date.parse(a.updated_at);
  });
}

// CodeMirror, Yjs e demais dependências do IDE só são baixados ao abrir o estúdio.
const GitHubImportModal = dynamic(
  () =>
    importWithRetry(() => import("@/components/projects/github-import-modal")).then(
      (module) => module.GitHubImportModal,
    ),
  { ssr: false },
);

const ProjectStudioModal = dynamic(
  () =>
    importWithRetry(() => import("@/components/account/project-studio-modal")).then(
      (module) => module.ProjectStudioModal,
    ),
  { ssr: false },
);

export function ProjectsWorkspace() {
  const isOnline = useIsOnline();
  const { t } = useI18n();
  const {
    user,
    profile,
    isLoading,
    isConfigured,
    authError,
    refreshProfile,
  } = useAuth();
  const userId = user?.id ?? null;

  const [projects, setProjects] = useState<SandboxProjectRow[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectsMessage, setProjectsMessage] = useState<string | null>(null);
  const [pinningProjectId, setPinningProjectId] = useState<string | null>(null);
  const [duplicatingProjectId, setDuplicatingProjectId] = useState<
    string | null
  >(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(
    null,
  );

  const [studioOpen, setStudioOpen] = useState(false);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const [githubImportOpen, setGitHubImportOpen] = useState(false);
  const [studioSessionKey, setStudioSessionKey] = useState(1);
  const [studioInitialLanguage, setStudioInitialLanguage] =
    useState<SandboxLanguage>("html_css_js");
  const [editingProject, setEditingProject] =
    useState<SandboxProjectRow | null>(null);
  const [sharedItems, setSharedItems] = useState<SharedProjectListItem[]>([]);
  const [collabBusyId, setCollabBusyId] = useState<string | null>(null);
  const [editingOwnerUsername, setEditingOwnerUsername] = useState<
    string | null
  >(null);
  const [isEditingCollaboratorProject, setIsEditingCollaboratorProject] =
    useState(false);
  const [savingStudio, setSavingStudio] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioMessage, setStudioMessage] = useState<string | null>(null);
  const handledProjectParamRef = useRef<string | null>(null);
  const handledGuidedParamRef = useRef<string | null>(null);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [guidedPickerOpen, setGuidedPickerOpen] = useState(false);
  const [guidedBusyId, setGuidedBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      (projects.length === 0 && sharedItems.length === 0)
    ) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("projeto");
    if (!requestedId || handledProjectParamRef.current === requestedId) {
      return;
    }
    const ownMatch = projects.find((item) => item.id === requestedId);
    const sharedMatch = sharedItems.find(
      (item) =>
        item.membership.status === "accepted" &&
        item.project?.id === requestedId,
    );
    const match = ownMatch ?? sharedMatch?.project ?? null;
    if (!match) {
      return;
    }
    handledProjectParamRef.current = requestedId;
    const frame = window.requestAnimationFrame(() => {
      setEditingProject(match);
      setIsEditingCollaboratorProject(!ownMatch && Boolean(sharedMatch));
      setEditingOwnerUsername(
        !ownMatch ? (sharedMatch?.ownerProfile?.username ?? null) : null,
      );
      setStudioInitialLanguage(match.primary_language);
      setStudioError(null);
      setStudioMessage(null);
      setStudioSessionKey((current) => current + 1);
      setStudioOpen(true);
    });

    params.delete("projeto");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [projects, sharedItems]);

  useEffect(() => {
    if (typeof window === "undefined" || !userId || !projectsLoaded || projectsError) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const templateId = params.get("guiado");
    if (!templateId || handledGuidedParamRef.current === templateId) {
      return;
    }
    handledGuidedParamRef.current = templateId;
    params.delete("guiado");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`,
    );
    void handleStartGuided(templateId);
    // handleStartGuided lê o estado atual; o parâmetro só é tratado uma vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, projectsLoaded, projectsError]);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let cancelled = false;

    async function fetchInitialProjects(targetUserId: string) {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      await Promise.resolve();
      if (cancelled) {
        return;
      }

      setLoadingProjects(true);
      setProjectsError(null);
      try {
        const [items, shared] = await Promise.all([
          listUserSandboxProjects(targetUserId, client),
          listSharedWithMeProjects(targetUserId, client).catch(() => []),
        ]);
        if (!cancelled) {
          setProjects(items);
          setSharedItems(shared);
        }
      } catch (error) {
        if (!cancelled) {
          setProjectsError(
            error instanceof Error
              ? error.message
              : "Não foi possível carregar seus projetos.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingProjects(false);
          setProjectsLoaded(true);
        }
      }
    }

    void fetchInitialProjects(userId);

    return () => {
      cancelled = true;
    };
  }, [userId]);

  async function loadProjects(targetUserId: string) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const [items, shared] = await Promise.all([
        listUserSandboxProjects(targetUserId, client),
        listSharedWithMeProjects(targetUserId, client).catch(() => []),
      ]);
      setProjects(items);
      setSharedItems(shared);
    } catch (error) {
      setProjectsError(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar seus projetos.",
      );
    } finally {
      setLoadingProjects(false);
    }
  }

  async function handleStartGuided(templateId: string) {
    const template = findGuidedProject(templateId);
    if (!template || !userId || guidedBusyId) return;
    setGuidedBusyId(templateId);
    try {
      const existingId = findLinkedProjectId(
        userId,
        templateId,
        projects.map((item) => item.id),
      );
      const existing = existingId
        ? (projects.find((item) => item.id === existingId) ?? null)
        : null;
      const project = existing ?? (await startGuidedProject(userId, template));
      if (!existing) {
        setProjects((current) => sortProjects([project, ...current]));
      }
      setGuidedPickerOpen(false);
      openEditProjectStudio(project);
    } catch {
      setProjectsError(t("studioPlus.guided.startFailed"));
    } finally {
      setGuidedBusyId(null);
    }
  }

  function openNewProjectStudio(language: SandboxLanguage) {
    setLanguagePickerOpen(false);
    setEditingProject(null);
    setIsEditingCollaboratorProject(false);
    setEditingOwnerUsername(null);
    setStudioInitialLanguage(language);
    setStudioError(null);
    setStudioMessage(null);
    setStudioSessionKey((current) => current + 1);
    setStudioOpen(true);
  }

  function openEditProjectStudio(project: SandboxProjectRow) {
    setEditingProject(project);
    setIsEditingCollaboratorProject(false);
    setEditingOwnerUsername(null);
    setStudioInitialLanguage(project.primary_language);
    setStudioError(null);
    setStudioMessage(null);
    setStudioSessionKey((current) => current + 1);
    setStudioOpen(true);
  }

  function openSharedProjectStudio(item: SharedProjectListItem) {
    if (!item.project) {
      return;
    }
    setEditingProject(item.project);
    setIsEditingCollaboratorProject(true);
    setEditingOwnerUsername(item.ownerProfile?.username ?? null);
    setStudioInitialLanguage(item.project.primary_language);
    setStudioError(null);
    setStudioMessage(null);
    setStudioSessionKey((current) => current + 1);
    setStudioOpen(true);
  }

  async function handleRespondSharedInvite(
    projectId: string,
    accept: boolean,
  ) {
    if (!userId) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setCollabBusyId(projectId);
    try {
      await respondProjectCollaboratorInvite(userId, projectId, accept, client);
      emitAppToast({
        tone: accept ? "success" : "info",
        title: accept ? "Convite aceito" : "Convite recusado",
        detail: accept
          ? "O projeto agora aparece na sua lista de compartilhados."
          : "Você recusou o convite de colaboração.",
        durationMs: 2600,
      });
      await loadProjects(userId);
    } catch (error) {
      emitProblemToast(
        buildCollabProblemDetails(error, "Não foi possível responder ao convite"),
      );
    } finally {
      setCollabBusyId(null);
    }
  }

  async function handleLeaveSharedProject(projectId: string) {
    if (!userId) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setCollabBusyId(projectId);
    try {
      await removeProjectCollaborator(userId, projectId, userId, client);
      emitAppToast({
        tone: "info",
        title: "Você saiu do projeto",
        detail: "A sessão colaborativa foi encerrada.",
        durationMs: 2600,
      });
      if (editingProject?.id === projectId && isEditingCollaboratorProject) {
        setStudioOpen(false);
        setEditingProject(null);
        setIsEditingCollaboratorProject(false);
      }
      await loadProjects(userId);
    } catch (error) {
      emitProblemToast(
        buildCollabProblemDetails(error, "Não foi possível sair do projeto"),
      );
    } finally {
      setCollabBusyId(null);
    }
  }

  async function handleSaveStudioProject(payload: ProjectStudioSubmitPayload) {
    if (!userId) {
      return;
    }

    setStudioError(null);
    setStudioMessage(null);
    setProjectsError(null);
    setProjectsMessage(null);

    if (!isOnline) {
      setStudioError(
        "Você está offline. Conecte-se à internet para salvar projetos.",
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setStudioError("Cliente Supabase não configurado.");
      return;
    }

    setSavingStudio(true);
    try {
      if (!profile) {
        await refreshProfile();
      }

      if (editingProject) {
        const updated = await updateSandboxProject(
          userId,
          editingProject.id,
          {
            title: payload.title,
            description: payload.description,
            primaryLanguage: payload.primaryLanguage,
            visibility: payload.visibility,
            sourceCode: payload.sourceCode,
            files: payload.files ?? null,
            entryFile: payload.entryFile ?? null,
            isPinned: payload.isPinned,
            tags: payload.tags,
            repositoryUrl: payload.repositoryUrl,
            liveUrl: payload.liveUrl,
            expectedVersion: editingProject.version,
          },
          client,
        );

        void recordSandboxProjectVersion(
          userId,
          updated,
          "Salvamento manual",
          client,
        );

        setProjects((current) =>
          sortProjects(
            current.map((item) => (item.id === updated.id ? updated : item)),
          ),
        );
        setEditingProject(updated);
        setStudioMessage(
          `Projeto "${updated.title}" atualizado (v${updated.version}).`,
        );
      } else {
        const created = await createSandboxProject(
          userId,
          {
            title: payload.title,
            description: payload.description,
            primaryLanguage: payload.primaryLanguage,
            visibility: payload.visibility,
            sourceCode: payload.sourceCode,
            files: payload.files ?? null,
            entryFile: payload.entryFile ?? null,
            isPinned: payload.isPinned,
            tags: payload.tags,
            repositoryUrl: payload.repositoryUrl,
            liveUrl: payload.liveUrl,
          },
          client,
        );

        void recordSandboxProjectVersion(
          userId,
          created,
          "Versão inicial",
          client,
        );

        setProjects((current) => sortProjects([created, ...current]));
        setEditingProject(created);
        setStudioMessage(`Projeto "${created.title}" salvo no seu estúdio!`);
        setProjectsMessage(`Projeto "${created.title}" criado com sucesso.`);
      }
    } catch (error) {
      const problem = buildSandboxProblemDetails(
        error,
        "Não foi possível salvar o projeto",
      );
      emitProblemToast(problem);
      if (error instanceof SandboxProjectConflictError) {
        setStudioError(error.message);
        await loadProjects(userId);
      } else {
        setStudioError(problem.detail);
      }
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleAutoSaveStudioProject(
    payload: ProjectStudioSubmitPayload,
    summary = "Auto-save",
  ): Promise<SandboxProjectRow> {
    if (!userId || !editingProject) {
      throw new Error("Projeto ainda não inicializado para auto-save.");
    }
    if (!isOnline) {
      const problem = createProblemDetails({
        type: "https://codit.app/problems/sandbox-offline",
        title: "Sem conexão",
        status: 0,
        detail: "Conecte-se à internet para sincronizar o auto-save.",
      });
      emitProblemToast(problem);
      throw new Error(problem.detail);
    }
    const client = getSupabaseClient();
    if (!client) {
      throw new Error("Cliente Supabase não configurado.");
    }

    const updated = await updateSandboxProject(
      userId,
      editingProject.id,
      {
        title: payload.title,
        description: payload.description,
        primaryLanguage: payload.primaryLanguage,
        visibility: payload.visibility,
        sourceCode: payload.sourceCode,
        files: payload.files ?? null,
        entryFile: payload.entryFile ?? null,
        isPinned: payload.isPinned,
        tags: payload.tags,
        repositoryUrl: payload.repositoryUrl,
        liveUrl: payload.liveUrl,
        expectedVersion: editingProject.version,
      },
      client,
    );

    void recordSandboxProjectVersion(userId, updated, summary, client);

    setProjects((current) =>
      sortProjects(
        current.map((item) => (item.id === updated.id ? updated : item)),
      ),
    );
    setEditingProject(updated);
    return updated;
  }

  async function handleReloadEditingProject(): Promise<SandboxProjectRow | null> {
    if (!userId || !editingProject) {
      return null;
    }
    await loadProjects(userId);
    const client = getSupabaseClient();
    if (!client) {
      return null;
    }
    const freshList = await listUserSandboxProjects(userId, client);
    const refreshed =
      freshList.find((item) => item.id === editingProject.id) ?? null;
    if (refreshed) {
      setProjects(freshList);
      setEditingProject(refreshed);
      setStudioError(null);
    }
    return refreshed;
  }

  async function handleTogglePin(project: SandboxProjectRow) {
    if (!userId) {
      return;
    }

    setProjectsError(null);
    setProjectsMessage(null);

    if (!isOnline) {
      setProjectsError(
        "Você está offline. Conecte-se à internet para fixar projetos.",
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setProjectsError("Cliente Supabase não configurado.");
      return;
    }

    setPinningProjectId(project.id);
    try {
      const updated = await togglePinSandboxProject(userId, project, client);
      setProjects((current) =>
        sortProjects(
          current.map((item) => (item.id === updated.id ? updated : item)),
        ),
      );
      setProjectsMessage(
        updated.is_pinned
          ? `Projeto "${updated.title}" fixado no topo.`
          : `Projeto "${updated.title}" desafixado.`,
      );
    } catch (error) {
      if (error instanceof SandboxProjectConflictError) {
        setProjectsError(error.message);
        await loadProjects(userId);
      } else {
        setProjectsError(
          error instanceof Error
            ? error.message
            : "Não foi possível atualizar a fixação do projeto.",
        );
      }
    } finally {
      setPinningProjectId(null);
    }
  }

  async function handleDuplicateProject(project: SandboxProjectRow) {
    if (!userId) {
      return;
    }

    setProjectsError(null);
    setProjectsMessage(null);

    if (!isOnline) {
      setProjectsError(
        "Você está offline. Conecte-se à internet para duplicar projetos.",
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setProjectsError("Cliente Supabase não configurado.");
      return;
    }

    setDuplicatingProjectId(project.id);
    try {
      const copyTitle = `${project.title} (Cópia)`.slice(0, 120);
      const created = await createSandboxProject(
        userId,
        {
          title: copyTitle,
          description: project.description,
          primaryLanguage: project.primary_language,
          sourceCode: project.source_code,
          files: project.files ?? null,
          visibility: "private",
          isPinned: false,
          tags: project.tags,
          repositoryUrl: project.repository_url,
          liveUrl: project.live_url,
        },
        client,
      );

      setProjects((current) => sortProjects([created, ...current]));
      setProjectsMessage(`Cópia "${created.title}" criada.`);
    } catch (error) {
      setProjectsError(
        error instanceof Error
          ? error.message
          : "Não foi possível duplicar o projeto.",
      );
    } finally {
      setDuplicatingProjectId(null);
    }
  }

  async function handleDeleteProject(project: SandboxProjectRow) {
    if (!userId) {
      return;
    }

    setProjectsError(null);
    setProjectsMessage(null);

    if (!isOnline) {
      setProjectsError(
        "Você está offline. Conecte-se à internet para excluir o projeto.",
      );
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setProjectsError("Cliente Supabase não configurado.");
      return;
    }

    setDeletingProjectId(project.id);
    try {
      const removed = await softDeleteSandboxProject(
        userId,
        project.id,
        client,
      );
      if (removed) {
        setProjects((current) =>
          current.filter((item) => item.id !== project.id),
        );
        if (editingProject?.id === project.id) {
          setStudioOpen(false);
          setEditingProject(null);
        }
        setProjectsMessage(`Projeto "${project.title}" removido.`);
      }
    } catch (error) {
      setProjectsError(
        error instanceof Error
          ? error.message
          : "Não foi possível remover o projeto.",
      );
    } finally {
      setDeletingProjectId(null);
    }
  }

  if (isLoading) {
    return (
      <main className="w-full space-y-6 px-4 py-10 sm:px-6 lg:px-8">
        <SkeletonList count={4} label="Carregando seu estúdio de projetos..." />
      </main>
    );
  }

  if (!userId) {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-2xl flex-col items-center justify-center px-4 py-10 text-center">
        <div className="w-full space-y-6 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
          <div className="flex justify-center">
            <OctopyBadge
              size={56}
              variant="coding"
              decorative={false}
              className="rounded-md"
            />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl">
              Seu estúdio de projetos no Codit
            </h1>
            <p className="mx-auto max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
              {isConfigured
                ? "Entre ou crie sua conta gratuita para desenvolver mini-projetos em 15 linguagens, executar previews isolados no Sandbox e salvar tudo na nuvem."
                : "Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no .env.local e faça login para acessar seu estúdio."}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {FEATURED_STUDIO_LANGUAGES.map((lang) => {
              const meta = getLanguageMeta(lang);
              return (
                <span
                  key={lang}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                >
                  <LanguageIcon language={lang} size={14} />
                  <span>{meta.shortLabel}</span>
                </span>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/auth?mode=signup"
              className="inline-flex min-h-10 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
            >
              Criar conta gratuita
            </Link>
            <Link
              href="/auth"
              className="inline-flex min-h-10 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] hover:bg-[var(--bg-elevated)]"
            >
              Entrar
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const breakdown = computeLanguageBreakdown(projects);
  const publicCount = projects.filter(
    (item) => item.visibility === "public_portfolio",
  ).length;
  const friendsCount = projects.filter(
    (item) => item.visibility === "friends",
  ).length;
  const pinnedCount = projects.filter((item) => item.is_pinned).length;

  return (
    <main className="flex w-full flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      {authError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)] sm:text-sm"
        >
          <p className="min-w-0 flex-1">{authError}</p>
          <button
            type="button"
            onClick={() => void refreshProfile()}
            disabled={!isOnline}
            className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
          >
            Tentar novamente
          </button>
        </div>
      ) : null}

      {/* Cabeçalho aberto estilo IDE */}
      <header className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1
            id="studio-page-title"
            className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl"
          >
            Projetos
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-secondary)]">
            Estúdio multi-arquivo com Sandbox isolado (Web e Python via Pyodide
            Worker) e versionamento por projeto.
          </p>
        </div>

        <div className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:items-center">
          <button
            type="button"
            onClick={() => void loadProjects(userId)}
            disabled={loadingProjects || !isOnline}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60 sm:text-sm"
          >
            {loadingProjects ? "Atualizando..." : "Atualizar"}
          </button>
          <button
            type="button"
            onClick={() => setGitHubImportOpen(true)}
            disabled={!isOnline}
            className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] disabled:opacity-60 sm:text-sm"
          >
            Importar do GitHub
          </button>
          <button
            type="button"
            onClick={() => setLanguagePickerOpen(true)}
            className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] sm:text-sm"
          >
            Novo projeto
          </button>
        </div>
      </header>

      {/* Faixa compacta de métricas + atalhos de linguagem */}
      <section
        aria-labelledby="studio-page-title"
        className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      >
        <div className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-3.5 py-2.5">
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Projetos
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[var(--text-primary)]">
              {projects.length}
            </p>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Linguagens
            </p>
            <div className="mt-0.5 flex items-center gap-2">
              <p className="font-mono text-lg font-semibold text-[var(--text-primary)]">
                {breakdown.length}
              </p>
              {breakdown.length > 0 ? (
                <div className="flex items-center -space-x-1">
                  {breakdown.slice(0, 4).map((item) => (
                    <LanguageIcon
                      key={item.language}
                      language={item.language}
                      size={14}
                      className="rounded-sm ring-1 ring-[var(--bg-surface)]"
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Comunidade
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[var(--text-primary)]">
              {publicCount + friendsCount}
            </p>
            <p className="font-mono text-[11px] text-[var(--text-secondary)]">
              {publicCount} públicos · {friendsCount} amigos
            </p>
          </div>

          <div className="px-3.5 py-2.5">
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Fixados
            </p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-[var(--text-primary)]">
              {pinnedCount}
            </p>
          </div>
        </div>

        {/* Barra de início rápido estilo h-9 */}
        <div className="flex min-h-9 flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5">
          <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
            Novo em
          </span>
          <div className="codit-no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            {FEATURED_STUDIO_LANGUAGES.map((lang) => {
              const meta = getLanguageMeta(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => openNewProjectStudio(lang)}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]"
                >
                  <LanguageIcon language={lang} size={13} />
                  <span>{meta.fileName}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setGuidedPickerOpen(true)}
              className="inline-flex h-7 shrink-0 items-center rounded-md border border-dashed border-[var(--border-strong)] px-2.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-canvas)]"
            >
              {t("studioPlus.guided.start")}
            </button>
          </div>
        </div>

        {breakdown.length > 0 ? (
          <div className="flex h-1 w-full overflow-hidden bg-[var(--bg-elevated)]">
            {breakdown.map((item) => (
              <div
                key={item.language}
                title={`${item.meta.label}: ${item.percent}%`}
                style={{
                  width: `${item.percent}%`,
                  backgroundColor: item.meta.accentHex,
                }}
              />
            ))}
          </div>
        ) : null}
      </section>

      <ProjectsShowcasePanel
        hideTopHeader
        projects={projects}
        isLoading={loadingProjects}
        isOnline={isOnline}
        error={projectsError}
        message={projectsMessage}
        deletingProjectId={deletingProjectId}
        pinningProjectId={pinningProjectId}
        duplicatingProjectId={duplicatingProjectId}
        onCreateNew={(language) =>
          language ? openNewProjectStudio(language) : setLanguagePickerOpen(true)
        }
        onOpenProject={openEditProjectStudio}
        onTogglePin={handleTogglePin}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onRefresh={() => loadProjects(userId)}
      />

      {sharedItems.length > 0 ? (
        <section
          aria-label="Projetos compartilhados comigo"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Compartilhados comigo
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Convites de pair programming e projetos de amigos abertos para
                edição em tempo real.
              </p>
            </div>
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {sharedItems.length}
            </span>
          </div>

          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {sharedItems.map((item) => {
              const isPending = item.membership.status === "pending";
              const isBusy = collabBusyId === item.membership.project_id;
              const ownerLabel =
                item.ownerProfile?.full_name?.trim() ||
                (item.ownerProfile?.username
                  ? `@${item.ownerProfile.username}`
                  : "Amigo");
              return (
                <li
                  key={item.membership.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {item.project ? (
                        <LanguageIcon
                          language={item.project.primary_language}
                          size={14}
                        />
                      ) : null}
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {item.project?.title ?? "Convite de projeto"}
                      </p>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
                      Dono: {ownerLabel}
                      {isPending ? " · Convite pendente" : " · Colaborador"}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleRespondSharedInvite(
                              item.membership.project_id,
                              true,
                            )
                          }
                          className="min-h-8 rounded-md bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                        >
                          Aceitar
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleRespondSharedInvite(
                              item.membership.project_id,
                              false,
                            )
                          }
                          className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--danger)] hover:text-[var(--danger)] disabled:opacity-50"
                        >
                          Recusar
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || !item.project}
                          onClick={() => openSharedProjectStudio(item)}
                          className="min-h-8 rounded-md bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                        >
                          Abrir no estúdio
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleLeaveSharedProject(
                              item.membership.project_id,
                            )
                          }
                          className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--danger)] hover:text-[var(--danger)] disabled:opacity-50"
                        >
                          Sair
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {githubImportOpen ? (
        <GitHubImportModal
          userId={userId}
          isOnline={isOnline}
          onClose={() => setGitHubImportOpen(false)}
          onImported={(project) => {
            setGitHubImportOpen(false);
            setProjects((current) => [project, ...current]);
            openEditProjectStudio(project);
            emitAppToast({
              tone: "success",
              title: "Repositório importado",
              detail: "Edite no Estúdio e use Enviar ao GitHub para fazer commit.",
            });
          }}
        />
      ) : null}

      {languagePickerOpen ? (
        <NewProjectLanguagePicker
          onPick={openNewProjectStudio}
          onClose={() => setLanguagePickerOpen(false)}
        />
      ) : null}

      {guidedPickerOpen ? (
        <GuidedProjectPicker
          busyId={guidedBusyId}
          onPick={(templateId) => void handleStartGuided(templateId)}
          onClose={() => setGuidedPickerOpen(false)}
        />
      ) : null}

      {studioOpen ? (
        <ProjectStudioModal
          key={studioSessionKey}
          userId={userId}
          currentUsername={profile?.username ?? "estudante"}
          currentDisplayName={
            profile?.full_name?.trim() || profile?.username || "Estudante"
          }
          isCollaboratorMode={isEditingCollaboratorProject}
          ownerUsername={editingOwnerUsername}
          editingProject={editingProject}
          initialLanguage={studioInitialLanguage}
          isSaving={savingStudio}
          isOnline={isOnline}
          error={studioError}
          message={studioMessage}
          onClose={() => setStudioOpen(false)}
          onSubmit={handleSaveStudioProject}
          onAutoSave={
            isEditingCollaboratorProject
              ? undefined
              : handleAutoSaveStudioProject
          }
          onReloadProject={
            isEditingCollaboratorProject
              ? undefined
              : handleReloadEditingProject
          }
          onLeaveCollaboration={
            isEditingCollaboratorProject && editingProject
              ? () => handleLeaveSharedProject(editingProject.id)
              : undefined
          }
        />
      ) : null}
    </main>
  );
}

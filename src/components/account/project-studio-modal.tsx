"use client";

import { CodeImageDialog } from "@/components/account/project-studio/code-image-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  readIdeLayoutPrefs,
  writeIdeLayoutPrefs,
  type IdeLayoutPrefs,
} from "@/components/account/project-studio/ide-layout-prefs";
import {
  useStudioFileOperations,
} from "@/components/account/project-studio/use-studio-file-operations";
import {
  useStudioFileTransfer,
} from "@/components/account/project-studio/use-studio-file-transfer";
import { AssistantPanel } from "@/components/ai/assistant-panel";
import {
  WorkspaceWindowLayer,
} from "@/components/workspace/workspace-window-layer";
import {
  MAIN_SOURCE,
  openWindow,
  readWorkspace,
  writeWorkspace,
  type WorkspaceState,
} from "@/modules/workspace/window-manager";
import {
  ProjectStudioEditorPane,
} from "@/components/account/project-studio/project-studio-editor-pane";
import {
  ProjectStudioEditorSettingsBar,
} from "@/components/account/project-studio/project-studio-editor-settings-bar";
import { ProjectStudioDetailsSheet } from "@/components/account/project-studio/project-studio-details-sheet";
import {
  ProjectStudioMetadataBar,
  type ProjectStudioMetadataBarProps,
} from "@/components/account/project-studio/project-studio-metadata-bar";
import {
  GitHubPushDialog,
  useProjectGitHubLink,
} from "@/components/sandbox/github-push-dialog";
import {
  AUTO_SAVE_DEBOUNCE_MS,
  canFormatStudioLanguage,
  normalizeProjectTag,
  type AutoSaveStatus,
  type ProjectStudioModalProps,
  type ProjectStudioSubmitPayload,
} from "@/components/account/project-studio/project-studio-types";
import {
  ProjectStudioVersionsDrawer,
} from "@/components/account/project-studio/project-studio-versions-drawer";
import { useFollowPeer } from "@/components/account/project-studio/use-follow-peer";
import {
  useStudioVersionHistory,
} from "@/components/account/project-studio/use-studio-version-history";
import {
  ProjectSearchModal,
} from "@/components/account/project-studio/project-search-modal";
import {
  QuickOpenModal,
} from "@/components/account/project-studio/quick-open-modal";
import { GuidedChecklistPanel } from "@/components/account/project-studio/guided-checklist-panel";
import { ProjectConflictDialog } from "@/components/account/project-studio/project-conflict-dialog";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { isPubliclyLinkableVisibility } from "@/modules/social/public-project-link";
import { CollabPresenceBar } from "@/components/sandbox/collab-presence-bar";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import {
  ProjectCollaboratorsModal,
} from "@/components/sandbox/project-collaborators-modal";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { emitAppToast, emitProblemToast } from "@/lib/app-toast";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  SandboxLanguage,
  SandboxProjectVersionRow,
  SandboxVisibility,
} from "@/lib/supabase/database.types";
import type {
  ProjectCollaboratorWithProfile,
} from "@/modules/sandbox/collab/collab-schemas";
import {
  listProjectCollaborators,
} from "@/modules/sandbox/collab/collab-service";
import {
  useProjectCollaboration,
} from "@/modules/sandbox/collab/use-project-collaboration";
import { isReceivedProject } from "@/modules/sandbox/received-projects";
import { applyDiffHunk, readDiffBefore, type FileDiffResult } from "@/modules/sandbox/sandbox-diff";
import {
  getLanguageMeta,
  isStarterCodeSample,
  LANGUAGE_CATALOG,
} from "@/modules/sandbox/language-catalog";
import {
  formatCodeWithPrettier,
  type PrettierTargetLanguage,
} from "@/modules/sandbox/prettier-formatter";
import {
  ALLOWED_PROJECT_FILE_EXTENSIONS,
  compileProjectFilesToSource,
  getDefaultActiveTab,
  getStarterFilesForLanguage,
  getTotalFilesLength,
  isMultiFileWebLanguage,
  resolveEntryFile,
  resolveProjectFiles,
  SANDBOX_FILE_LIMITS,
  type SandboxProjectFiles,
} from "@/modules/sandbox/sandbox-files";
import {
  buildSandboxProblemDetails,
  SandboxProjectConflictError,
} from "@/modules/sandbox/sandbox-project-service";
import { DEFAULT_EDITOR_PREFS } from "@/modules/theme/appearance-catalog";
import { useAppearanceOptional } from "@/modules/theme/appearance-provider";

export type { ProjectStudioSubmitPayload };

function resolvePrettierTargetForFile(
  filePath: string,
  fallbackLanguage: SandboxLanguage,
): PrettierTargetLanguage | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "html";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "javascript";
  if (fallbackLanguage === "html" || fallbackLanguage === "html_css_js") {
    return "html";
  }
  if (fallbackLanguage === "css") return "css";
  if (fallbackLanguage === "javascript" || fallbackLanguage === "nodejs") {
    return "javascript";
  }
  return null;
}

export function ProjectStudioModal({
  userId = null,
  currentUsername = "estudante",
  currentDisplayName = "Estudante",
  isCollaboratorMode = false,
  ownerUsername = null,
  editingProject,
  initialLanguage = "html_css_js",
  isSaving,
  isOnline,
  error,
  message,
  onClose,
  onSubmit,
  onAutoSave,
  onReloadProject,
  onLeaveCollaboration,
}: ProjectStudioModalProps) {
  const { t, locale } = useI18n();
  const startingLanguage = editingProject?.primary_language ?? initialLanguage;
  const startingCode =
    editingProject?.source_code ??
    LANGUAGE_CATALOG[startingLanguage].starterCode;
  // Valores iniciais calculados uma única vez (props mudam só com novo `key`).
  const [startingFiles] = useState(() =>
    resolveProjectFiles(
      startingLanguage,
      startingCode,
      editingProject?.files ?? null,
    ),
  );
  const [startingEntry] = useState(() =>
    resolveEntryFile(
      startingLanguage,
      startingFiles,
      editingProject?.entry_file ?? null,
    ),
  );

  const [title, setTitle] = useState(editingProject?.title ?? "");
  const [description, setDescription] = useState(
    editingProject?.description ?? "",
  );
  const [language, setLanguage] = useState<SandboxLanguage>(startingLanguage);
  const [visibility, setVisibility] = useState<SandboxVisibility>(
    editingProject?.visibility ?? "private",
  );
  const [files, setFiles] = useState<SandboxProjectFiles>(startingFiles);
  // A sessão em dupla lê e escreve fora da renderização: precisa do valor de agora.
  const filesRef = useRef(startingFiles);
  const [folders, setFolders] = useState<string[]>([]);
  const [entryFile, setEntryFile] = useState<string>(startingEntry);
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    const keys = Object.keys(startingFiles);
    if (keys.length <= 3) return keys;
    return [startingEntry];
  });
  const [activeFile, setActiveFile] = useState<string>(startingEntry);
  const [savedFilesSnapshot, setSavedFilesSnapshot] =
    useState<SandboxProjectFiles>(startingFiles);

  const [isPinned, setIsPinned] = useState(editingProject?.is_pinned ?? false);
  const [tags, setTags] = useState<string[]>(editingProject?.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [repositoryUrl, setRepositoryUrl] = useState(
    editingProject?.repository_url ?? "",
  );
  const [liveUrl, setLiveUrl] = useState(editingProject?.live_url ?? "");
  const [mobilePane, setMobilePane] = useState<"editor" | "preview">("editor");
  const [confirmTemplateSwap, setConfirmTemplateSwap] = useState(false);
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [codeImageOpen, setCodeImageOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [ideLayout, setIdeLayout] = useState<IdeLayoutPrefs>(() =>
    readIdeLayoutPrefs(),
  );
  const [quickOpenVisible, setQuickOpenVisible] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);

  const sessionScope = useId();
  const workspaceKey = editingProject?.id ?? "new";
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    readWorkspace(workspaceKey),
  );
  const handleUpdateWorkspace = useCallback(
    (updater: (prev: WorkspaceState) => WorkspaceState) => {
      setWorkspace((prev) => {
        const next = updater(prev);
        if (next !== prev) writeWorkspace(workspaceKey, next);
        return next;
      });
    },
    [workspaceKey],
  );

  const [runTrigger, setRunTrigger] = useState(0);
  const [startPaused] = useState(() => isCollaboratorMode || isReceivedProject(editingProject?.id));
  const [isFormatting, setIsFormatting] = useState(false);

  const [autoSaveStatus, setAutoSaveStatus] = useState<AutoSaveStatus>(
    editingProject ? "saved" : "idle",
  );
  const [editorSettingsOpen, setEditorSettingsOpen] = useState(false);
  const [collabModalOpen, setCollabModalOpen] = useState(false);
  const [githubPushOpen, setGitHubPushOpen] = useState(false);
  const [collaborators, setCollaborators] = useState<
    ProjectCollaboratorWithProfile[]
  >([]);

  const appearance = useAppearanceOptional();
  const editorPrefs = appearance?.editorPrefs ?? DEFAULT_EDITOR_PREFS;
  const visualViewport = useVisualViewport(true);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const mobileDetailsRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const isMultiFile = isMultiFileWebLanguage(language);
  const meta = getLanguageMeta(language);
  const isOwner = !isCollaboratorMode;
  const [titleRequested, setTitleRequested] = useState(false);
  const titleError =
    titleRequested && !title.trim()
      ? t("studio.titleRequired")
      : null;

  const handleUpdateIdeLayout = useCallback(
    (updater: (prev: IdeLayoutPrefs) => IdeLayoutPrefs) => {
      setIdeLayout((prev) => {
        const next = updater(prev);
        writeIdeLayoutPrefs(next);
        return next;
      });
    },
    [],
  );

  // Sincroniza estado de tela cheia com Fullscreen API do navegador
  useEffect(() => {
    function handleFullscreenChange() {
      if (typeof document === "undefined") return;
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((current) => {
      const next = !current;
      if (next) {
        const target = dialogRef.current;
        if (target && typeof target.requestFullscreen === "function") {
          void target.requestFullscreen().catch(() => {
            // Fallback em CSS expandido já fica ativo quando isFullscreen === true
          });
        }
      } else if (
        typeof document !== "undefined" &&
        document.fullscreenElement &&
        typeof document.exitFullscreen === "function"
      ) {
        void document.exitFullscreen().catch(() => undefined);
      }
      return next;
    });
  }, []);

  const handleExitFullscreen = useCallback(() => {
    if (
      typeof document !== "undefined" &&
      document.fullscreenElement &&
      typeof document.exitFullscreen === "function"
    ) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setIsFullscreen(false);
  }, []);

  const readLocalFiles = useCallback(() => filesRef.current, []);

  const handleCollabFiles = useCallback(
    (incoming: SandboxProjectFiles, incomingEntry: string | null) => {
      const current = filesRef.current;
      // Mantém a ordem dos arquivos: trocá-la contaria como mudança a salvar.
      const next: SandboxProjectFiles = {};
      for (const path of Object.keys(current)) {
        if (Object.hasOwn(incoming, path)) next[path] = incoming[path]!;
      }
      Object.assign(next, incoming);
      const paths = Object.keys(next);
      const sameList =
        paths.length === Object.keys(current).length &&
        paths.every((path) => Object.hasOwn(current, path));
      if (!sameList || paths.some((path) => next[path] !== current[path])) {
        filesRef.current = next;
        setFiles(next);
      }
      if (isOwner) return;
      const entry = incomingEntry && Object.hasOwn(next, incomingEntry) ? incomingEntry : null;
      if (entry) setEntryFile(entry);
      if (sameList) return;
      const fallback = entry ?? paths[0]!;
      setOpenTabs((tabs) => {
        const kept = tabs.filter((path) => Object.hasOwn(next, path));
        return kept.length > 0 ? kept : [fallback];
      });
      setActiveFile((path) => (Object.hasOwn(next, path) ? path : fallback));
    },
    [isOwner],
  );

  const handleCollabRevoked = useCallback(() => {
    emitAppToast({
      tone: "warning",
      title: t("studio.collab.revokedTitle"),
      detail: t("studio.collab.revokedBody"),
      durationMs: 4000,
    });
    onClose();
  }, [onClose, t]);

  const handleCollabLimitWarning = useCallback((detail: string) => {
    emitProblemToast(
      createProblemDetails({
        type: "https://codit.app/problems/collab-limit",
        title: t("studio.collab.limitTitle"),
        status: 429,
        detail,
      }),
    );
  }, [t]);

  const collab = useProjectCollaboration({
    enabled: Boolean(
      editingProject &&
      userId &&
      // Convite pendente já abre a sessão: quem aceitar encontra a pessoa dona aqui.
      (isCollaboratorMode || collaborators.length > 0),
    ),
    projectId: editingProject?.id ?? null,
    ownerId: editingProject?.user_id ?? null,
    userId,
    username: currentUsername,
    displayName: currentDisplayName,
    isOwner,
    activeTab: activeFile,
    entryFile,
    readLocalFiles,
    onFiles: handleCollabFiles,
    onRevoked: handleCollabRevoked,
    onLimitWarning: handleCollabLimitWarning,
  });

  const writeCollabFiles = collab.writeFiles;
  /** Toda mudança feita fora do editor passa por aqui, para chegar também às outras pessoas. */
  const commitFiles = useCallback<Dispatch<SetStateAction<SandboxProjectFiles>>>(
    (action) => {
      const next = typeof action === "function" ? action(filesRef.current) : action;
      if (next === filesRef.current) return;
      filesRef.current = next;
      setFiles(next);
      writeCollabFiles(next);
    },
    [writeCollabFiles],
  );

  // Alguém entrou sem estar na lista como aceito: o convite foi respondido agora.
  const hasNewPeer = collab.peers.some(
    (peer) =>
      peer.userId !== userId &&
      !collaborators.some(
        ({ membership }) =>
          membership.collaborator_id === peer.userId && membership.status === "accepted",
      ),
  );
  const projectId = editingProject?.id;
  useEffect(() => {
    if (!projectId || !userId || !isOwner || !isOnline) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    let cancelled = false;
    void listProjectCollaborators(projectId, client)
      .then((items) => {
        if (!cancelled) {
          setCollaborators(items);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasNewPeer, isOnline, isOwner, projectId, userId]);

  const effectiveSourceCode = useMemo(
    () => compileProjectFilesToSource(language, files, entryFile),
    [entryFile, files, language],
  );

  const currentPayload = useMemo<ProjectStudioSubmitPayload>(
    () => ({
      title,
      description,
      primaryLanguage: language,
      visibility,
      sourceCode: effectiveSourceCode.slice(
        0,
        SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE,
      ),
      files,
      entryFile,
      isPinned,
      tags,
      repositoryUrl,
      liveUrl,
    }),
    [
      description,
      effectiveSourceCode,
      entryFile,
      files,
      isPinned,
      language,
      liveUrl,
      repositoryUrl,
      tags,
      title,
      visibility,
    ],
  );

  const payloadSignature = useMemo(
    () => JSON.stringify(currentPayload),
    [currentPayload],
  );
  const lastSavedSignatureRef = useRef<string>(payloadSignature);
  const autoSaveInFlightRef = useRef(false);

  const hasUnsharedEdits = collab.hasUnsharedEdits;
  const requestClose = useCallback(() => {
    if (hasUnsharedEdits()) {
      setLeaveConfirmOpen(true);
    } else {
      onClose();
    }
  }, [hasUnsharedEdits, onClose]);

  useEffect(() => {
    if (!isCollaboratorMode) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsharedEdits()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsharedEdits, isCollaboratorMode]);

  const handleModalEscape = useCallback(() => {
    if (mobileMenuOpen) {
      setMobileMenuOpen(false);
      return;
    }
    if (projectMenuOpen) {
      setProjectMenuOpen(false);
      return;
    }
    if (mobileDetailsOpen) {
      setMobileDetailsOpen(false);
      return;
    }
    if (quickOpenVisible) {
      setQuickOpenVisible(false);
      return;
    }
    if (searchVisible) {
      setSearchVisible(false);
      return;
    }
    if (isFullscreen) {
      handleExitFullscreen();
      return;
    }
    requestClose();
  }, [
    handleExitFullscreen,
    isFullscreen,
    mobileDetailsOpen,
    mobileMenuOpen,
    requestClose,
    projectMenuOpen,
    quickOpenVisible,
    searchVisible,
  ]);

  useDialogA11y({
    open: true,
    containerRef: dialogRef,
    onClose: handleModalEscape,
  });

  useDialogA11y({
    open: mobileDetailsOpen,
    containerRef: mobileDetailsRef,
    onClose: () => setMobileDetailsOpen(false),
  });

  useEffect(() => {
    // No WebView do Android a rolagem é do <html>; travar só o body deixa a barra da página aparecendo.
    const { body, documentElement: html } = document;
    const previous = [
      body.style.overflow,
      html.style.overflow,
      html.style.overscrollBehavior,
    ];
    body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    return () => {
      [
        body.style.overflow,
        html.style.overflow,
        html.style.overscrollBehavior,
      ] = previous as [string, string, string];
    };
  }, []);

  const handleRunPreviewNow = useCallback(() => {
    setRunTrigger((current) => current + 1);
  }, []);

  const handleManualSave = useCallback(async () => {
    if (!isOwner || isSaving || !isOnline) {
      return;
    }
    if (!title.trim()) {
      // Leva o usuário até o campo: folha "Detalhes" no celular, barra no desktop.
      setTitleRequested(true);
      if (!window.matchMedia("(min-width: 1024px)").matches) {
        setMobileDetailsOpen(true);
      } else if (isFullscreen) {
        handleExitFullscreen();
      }
      return;
    }
    const snapshotSig = payloadSignature;
    await onSubmit(currentPayload);
    lastSavedSignatureRef.current = snapshotSig;
    setSavedFilesSnapshot(files);
    if (editingProject) {
      setAutoSaveStatus("saved");
    }
  }, [
    currentPayload,
    editingProject,
    files,
    handleExitFullscreen,
    isFullscreen,
    isOnline,
    isOwner,
    isSaving,
    onSubmit,
    payloadSignature,
    title,
  ]);

  const handleSelectFile = useCallback((filePath: string) => {
    setActiveFile(filePath);
    setOpenTabs((prev) =>
      prev.includes(filePath) ? prev : [...prev, filePath],
    );
  }, []);

  const { followedUserId, toggleFollow, stopFollowing } = useFollowPeer({
    peers: collab.peers,
    connected: collab.status === "connected",
    files,
    activeFile,
    onSelectFile: handleSelectFile,
  });

  const handleCloseTab = useCallback(
    (filePath: string) => {
      setOpenTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.indexOf(filePath);
        const next = prev.filter((item) => item !== filePath);
        if (activeFile === filePath) {
          const fallback = next[Math.max(0, idx - 1)] ?? next[0];
          if (fallback) setActiveFile(fallback);
        }
        return next;
      });
    },
    [activeFile],
  );

  const handleReorderTabs = useCallback((fromPath: string, toPath: string) => {
    setOpenTabs((prev) => {
      const fromIdx = prev.indexOf(fromPath);
      const toIdx = prev.indexOf(toPath);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      if (!moved) return prev;
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  // Atalhos de teclado do IDE (escopados somente enquanto o estúdio está aberto)
  useEffect(() => {
    function handleIdeKeyDown(event: globalThis.KeyboardEvent) {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-captures-keys]")
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;

      if (event.key === "F11") {
        event.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if (mod && event.shiftKey && event.key.toLowerCase() === "h") {
        event.preventDefault();
        setSearchVisible((prev) => !prev);
        return;
      }

      if (mod && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if (mod && !event.shiftKey && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === "s") {
          event.preventDefault();
          void handleManualSave();
          return;
        }
        if (lower === "b") {
          event.preventDefault();
          handleUpdateIdeLayout((prev) => ({
            ...prev,
            sidebarOpen: !prev.sidebarOpen,
          }));
          return;
        }
        if (lower === "j") {
          event.preventDefault();
          handleUpdateIdeLayout((prev) => ({
            ...prev,
            bottomOpen: !prev.bottomOpen,
          }));
          return;
        }
        if (lower === "p") {
          event.preventDefault();
          setQuickOpenVisible((prev) => !prev);
          return;
        }
        if (lower === "w" && openTabs.length > 1) {
          event.preventDefault();
          handleCloseTab(activeFile);
          return;
        }
      }

      if (event.key === "F5") {
        event.preventDefault();
        handleRunPreviewNow();
      }
    }

    window.addEventListener("keydown", handleIdeKeyDown);
    return () => {
      window.removeEventListener("keydown", handleIdeKeyDown);
    };
  }, [
    activeFile,
    handleCloseTab,
    handleManualSave,
    handleRunPreviewNow,
    handleToggleFullscreen,
    handleUpdateIdeLayout,
    openTabs.length,
  ]);

  // Auto-save com debounce de 1.5s para projetos já persistidos (somente dono)
  useEffect(() => {
    if (
      isCollaboratorMode ||
      !editingProject ||
      !onAutoSave ||
      !isOnline ||
      isSaving
    ) {
      return;
    }
    if (!title.trim() || autoSaveStatus === "conflict") {
      return;
    }
    if (payloadSignature === lastSavedSignatureRef.current) {
      return;
    }

    setAutoSaveStatus("dirty");

    const timer = window.setTimeout(() => {
      if (autoSaveInFlightRef.current) {
        return;
      }
      autoSaveInFlightRef.current = true;
      setAutoSaveStatus("saving");
      const snapshotSignature = payloadSignature;
      const filesSnapshot = files;

      void onAutoSave(currentPayload, "Auto-save")
        .then((savedProject) => {
          lastSavedSignatureRef.current = snapshotSignature;
          setSavedFilesSnapshot(filesSnapshot);
          setAutoSaveStatus("saved");
          collab.notifyOwnerSaved(savedProject.version);
        })
        .catch((err: unknown) => {
          emitProblemToast(
            buildSandboxProblemDetails(err, t("studio.error.autosave")),
          );
          if (err instanceof SandboxProjectConflictError) {
            setAutoSaveStatus("conflict");
            setConflictDialogOpen(true);
          } else {
            setAutoSaveStatus("error");
          }
        })
        .finally(() => {
          autoSaveInFlightRef.current = false;
        });
    }, AUTO_SAVE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    t,
    autoSaveStatus,
    collab,
    currentPayload,
    editingProject,
    files,
    isCollaboratorMode,
    isOnline,
    isSaving,
    onAutoSave,
    payloadSignature,
    title,
  ]);

  const dirtyFiles = useMemo(() => {
    const dirty = new Set<string>();
    for (const [path, content] of Object.entries(files)) {
      if (savedFilesSnapshot[path] !== content) {
        dirty.add(path);
      }
    }
    return dirty;
  }, [files, savedFilesSnapshot]);

  const { link: githubLink, setLink: setGitHubLink } = useProjectGitHubLink(
    editingProject?.id ?? null,
    Boolean(editingProject && isOwner),
  );
  const hasUnsavedStudioChanges =
    autoSaveStatus === "dirty" ||
    autoSaveStatus === "saving" ||
    dirtyFiles.size > 0;

  const {
    handleCreateFile,
    handleCreateFolder,
    handleRenameFile,
    handleMoveFolder,
    handleDuplicateFile,
    handleDeleteFile,
    handleDeleteFolder,
  } = useStudioFileOperations({
    files,
    activeFile,
    entryFile,
    setFiles: commitFiles,
    setFolders,
    setOpenTabs,
    setActiveFile,
    setEntryFile,
  });

  const {
    historyOpen,
    setHistoryOpen,
    versions,
    loadingVersions,
    restoringVersionId,
    setRestoringVersionId,
    comparingSnapshot,
    setComparingSnapshot,
    diffFileIndex,
    setDiffFileIndex,
    loadVersionHistory,
    toggleHistory: handleToggleHistory,
    versionDiffFiles,
    openVersionDiff: handleOpenVersionDiff,
  } = useStudioVersionHistory({
    userId,
    projectId: editingProject?.id ?? null,
    language,
    sourceCode: effectiveSourceCode,
    files,
  });

  const { handleExportProjectZip, handleImportFilesChange } =
    useStudioFileTransfer({
      language,
      files,
      effectiveSourceCode,
      exportBaseName: title.trim() || editingProject?.title || meta.label,
      setLanguage,
      setFiles: commitFiles,
      setEntryFile,
      setOpenTabs,
      setActiveFile,
      setRunTrigger,
    });

  function handleSelectLanguage(nextLanguage: SandboxLanguage) {
    setLanguage(nextLanguage);
    setConfirmTemplateSwap(false);

    if (!editingProject && isStarterCodeSample(effectiveSourceCode)) {
      const nextFiles = getStarterFilesForLanguage(nextLanguage);
      const nextEntry = getDefaultActiveTab(nextLanguage);
      commitFiles(nextFiles);
      setEntryFile(nextEntry);
      setOpenTabs(Object.keys(nextFiles));
      setActiveFile(nextEntry);
    }
  }

  function applyLanguageTemplate() {
    const starterFiles = getStarterFilesForLanguage(language);
    const nextEntry = getDefaultActiveTab(language);
    commitFiles(starterFiles);
    setFolders([]);
    setEntryFile(nextEntry);
    setOpenTabs(Object.keys(starterFiles));
    setActiveFile(nextEntry);
    setConfirmTemplateSwap(false);
    setRunTrigger((current) => current + 1);
  }

  function handleRequestTemplate() {
    if (isStarterCodeSample(effectiveSourceCode)) {
      applyLanguageTemplate();
      return;
    }
    setConfirmTemplateSwap(true);
  }

  function updateFileContent(filePath: string, nextContent: string) {
    if (nextContent.length > SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE) {
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.app/problems/sandbox-file-limit",
          title: t("studio.limit.fileTitle"),
          status: 422,
          detail: t("studio.limit.fileBody", { file: filePath, max: SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE.toLocaleString(locale) }),
        }),
      );
      return;
    }
    commitFiles((current) => {
      if (current[filePath] === nextContent) {
        return current;
      }
      const next = { ...current, [filePath]: nextContent };
      if (
        getTotalFilesLength(next) > SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS
      ) {
        emitProblemToast(
          createProblemDetails({
            type: "https://codit.app/problems/sandbox-project-limit",
            title: t("studio.limit.projectTitle"),
            status: 422,
            detail: t("studio.limit.projectBody", { max: SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS.toLocaleString(locale) }),
          }),
        );
        return current;
      }
      return next;
    });
  }

  const canFormatCurrentEditor = useMemo(
    () =>
      Boolean(resolvePrettierTargetForFile(activeFile, language)) ||
      canFormatStudioLanguage(language, isMultiFile),
    [activeFile, isMultiFile, language],
  );

  const handleFormatCurrentCode = useCallback(async () => {
    const targetLang = resolvePrettierTargetForFile(activeFile, language);
    if (!targetLang || isFormatting) {
      return;
    }

    const rawCode = files[activeFile] ?? "";
    setIsFormatting(true);
    try {
      const formatted = await formatCodeWithPrettier(rawCode, targetLang, {
        tabWidth: editorPrefs.tabSize,
      });
      if (collab.isActive) {
        collab.replaceFileText(activeFile, formatted);
      } else {
        updateFileContent(activeFile, formatted);
      }
      emitAppToast({
        tone: "success",
        title: t("studio.format.doneTitle"),
        detail: t("studio.format.doneBody", { file: activeFile }),
        durationMs: 2500,
      });
    } catch (err) {
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.app/problems/sandbox-format-error",
          title: t("studio.format.errorTitle"),
          status: 422,
          detail:
            err instanceof Error
              ? err.message
              : t("studio.format.errorBody"),
        }),
      );
    } finally {
      setIsFormatting(false);
    }
  }, [activeFile, collab, editorPrefs.tabSize, files, isFormatting, language, t]);

  function handleTakeHunk(fileDiff: FileDiffResult, hunkStart: number) {
    const path = fileDiff.fileName;
    const current = filesRef.current[path];
    // Alguém editou o arquivo entre a tela e o clique: a comparação nova já vai aparecer.
    if (current === undefined || current.replace(/\r\n/g, "\n") !== readDiffBefore(fileDiff.lines)) return;
    commitFiles((files) => ({ ...files, [path]: applyDiffHunk(fileDiff.lines, hunkStart) }));
    emitAppToast({
      tone: "success",
      title: t("studio.versions.partTaken", { version: comparingSnapshot?.version ?? "", file: path }),
      detail: t("studio.versions.partTakenDetail"),
    });
  }

  async function handleRestoreVersion(snapshot: SandboxProjectVersionRow) {
    if (!editingProject) {
      return;
    }
    setRestoringVersionId(snapshot.id);
    try {
      const nextLang = snapshot.primary_language;
      const restoredFiles = resolveProjectFiles(
        nextLang,
        snapshot.source_code,
        snapshot.files,
      );
      const restoredEntry = resolveEntryFile(
        nextLang,
        restoredFiles,
        snapshot.entry_file ?? null,
      );
      const restoredSource = compileProjectFilesToSource(
        nextLang,
        restoredFiles,
        restoredEntry,
      );

      setLanguage(nextLang);
      setTitle(snapshot.title);
      commitFiles(restoredFiles);
      setEntryFile(restoredEntry);
      setOpenTabs(Object.keys(restoredFiles).slice(0, 5));
      setActiveFile(restoredEntry);
      setRunTrigger((current) => current + 1);

      if (onAutoSave && isOnline) {
        const restoredPayload: ProjectStudioSubmitPayload = {
          ...currentPayload,
          title: snapshot.title,
          primaryLanguage: nextLang,
          sourceCode: restoredSource,
          files: restoredFiles,
          entryFile: restoredEntry,
        };
        setAutoSaveStatus("saving");
        await onAutoSave(restoredPayload, t("projectStudio.restoredFromVversion", { version: snapshot.version }));
        lastSavedSignatureRef.current = JSON.stringify(restoredPayload);
        setSavedFilesSnapshot(restoredFiles);
        setAutoSaveStatus("saved");
        await loadVersionHistory();
      }

      emitAppToast({
        tone: "success",
        title: t("studio.restore.doneTitle", { version: snapshot.version }),
        detail: t("studio.restore.doneBody"),
      });
      setComparingSnapshot(null);
      setHistoryOpen(false);
    } catch (err) {
      emitProblemToast(
        buildSandboxProblemDetails(err, t("studio.restore.error")),
      );
      if (err instanceof SandboxProjectConflictError) {
        setAutoSaveStatus("conflict");
        setConflictDialogOpen(true);
      }
    } finally {
      setRestoringVersionId(null);
    }
  }

  async function handleResolveConflictReload() {
    if (!onReloadProject) {
      return;
    }
    const fresh = await onReloadProject();
    if (!fresh) {
      return;
    }
    const nextFiles = resolveProjectFiles(
      fresh.primary_language,
      fresh.source_code,
      fresh.files ?? null,
    );
    const nextEntry = resolveEntryFile(
      fresh.primary_language,
      nextFiles,
      fresh.entry_file ?? null,
    );
    const nextSource = compileProjectFilesToSource(
      fresh.primary_language,
      nextFiles,
      nextEntry,
    );

    setTitle(fresh.title);
    setDescription(fresh.description ?? "");
    setLanguage(fresh.primary_language);
    setVisibility(fresh.visibility);
    setIsPinned(fresh.is_pinned);
    setTags(fresh.tags);
    setRepositoryUrl(fresh.repository_url ?? "");
    setLiveUrl(fresh.live_url ?? "");
    commitFiles(nextFiles);
    setEntryFile(nextEntry);
    setOpenTabs(Object.keys(nextFiles).slice(0, 5));
    setActiveFile(nextEntry);
    setSavedFilesSnapshot(nextFiles);

    const reloadedPayload: ProjectStudioSubmitPayload = {
      title: fresh.title,
      description: fresh.description ?? "",
      primaryLanguage: fresh.primary_language,
      visibility: fresh.visibility,
      sourceCode: nextSource,
      files: nextFiles,
      entryFile: nextEntry,
      isPinned: fresh.is_pinned,
      tags: fresh.tags,
      repositoryUrl: fresh.repository_url ?? "",
      liveUrl: fresh.live_url ?? "",
    };
    lastSavedSignatureRef.current = JSON.stringify(reloadedPayload);
    setAutoSaveStatus("saved");
    setRunTrigger((current) => current + 1);
    emitAppToast({
      tone: "info",
      title: t("studio.reload.doneTitle", { version: fresh.version }),
      detail: t("studio.reload.doneBody"),
    });
  }

  function addTag(rawTag: string) {
    const cleaned = normalizeProjectTag(rawTag, tags);
    if (!cleaned) {
      setTagInput("");
      return;
    }
    setTags((current) => [...current, cleaned]);
    setTagInput("");
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagInput);
    }
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await handleManualSave();
  }

  // Painel lateral e janelas flutuantes usam a mesma configuração do Octopy.
  function renderOctopy() {
    return (
      <AssistantPanel
        projectId={editingProject?.id ?? null}
        files={files}
        onApplyPatch={
          collab.bindings
            ? null
            : (patch, kind) => {
                if (
                  patch.content.length > SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE
                ) {
                  return t("studio.octopy.fileTooBig");
                }
                if (kind === "create") {
                  if (isCollaboratorMode) {
                    return t("studio.octopy.ownerOnly");
                  }
                  const failure = handleCreateFile(patch.path);
                  if (failure) return failure;
                }
                updateFileContent(patch.path, patch.content);
                return null;
              }
        }
      />
    );
  }

  const activeCodeForStats = files[activeFile] ?? "";
  const lineCount = activeCodeForStats
    ? activeCodeForStats.split(/\r?\n/).length
    : 0;
  const octopyStudioTip = meta.supportsLivePreview
    ? t("studio.tip.web")
    : meta.defaultRuntimeTarget === "client_pyodide"
      ? t("studio.tip.python")
      : t("studio.tip.generic", { file: entryFile });

  const acceptImportAttr = `.zip,${ALLOWED_PROJECT_FILE_EXTENSIONS.join(",")}`;

  // Em mobile com teclado aberto, prende a altura exata do visualViewport
  const dialogInlineStyle: CSSProperties | undefined =
    visualViewport.keyboardOpen && visualViewport.height
      ? {
          height: `${visualViewport.height}px`,
          maxHeight: `${visualViewport.height}px`,
          transform:
            visualViewport.offsetTop > 0
              ? `translateY(${visualViewport.offsetTop}px)`
              : undefined,
        }
      : undefined;

  // Mesmas props na barra do computador e na folha de detalhes do celular.
  const metadataBarProps = {
    title,
    description,
    language,
    visibility,
    isPinned,
    tags,
    tagInput,
    repositoryUrl,
    liveUrl,
    isOwner,
    isCollaboratorMode,
    ownerUsername,
    confirmTemplateSwap,
    metaFileName: entryFile,
    publicLinkProjectId:
      editingProject && isOwner && isPubliclyLinkableVisibility(visibility)
        ? editingProject.id
        : null,
    onTitleChange: setTitle,
    onDescriptionChange: setDescription,
    onSelectLanguage: handleSelectLanguage,
    onVisibilityChange: setVisibility,
    onTagInputChange: setTagInput,
    onTagKeyDown: handleTagKeyDown,
    onAddTag: addTag,
    onRemoveTag: (tag: string) =>
      setTags((current) => current.filter((item) => item !== tag)),
    onRepositoryUrlChange: setRepositoryUrl,
    onLiveUrlChange: setLiveUrl,
    onPinnedChange: setIsPinned,
    onRequestTemplate: handleRequestTemplate,
    onApplyTemplate: applyLanguageTemplate,
    onCancelTemplateSwap: () => setConfirmTemplateSwap(false),
  } satisfies Omit<
    ProjectStudioMetadataBarProps,
    "showOptionalDetails" | "onToggleOptionalDetails"
  >;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studio-modal-title"
      className={`fixed inset-0 z-50 flex items-start justify-center bg-black/75 sm:items-center ${
        isFullscreen ? "p-0" : "p-0 sm:p-4"
      }`}
    >
      <div
        ref={dialogRef}
        style={dialogInlineStyle}
        className={`relative flex w-full flex-col overflow-hidden bg-[var(--bg-surface)] shadow-sm ${
          isFullscreen
            ? "h-dvh max-w-none rounded-none border-0"
            : "h-dvh max-w-6xl rounded-none border-0 sm:h-[92dvh] sm:rounded-lg sm:border sm:border-[var(--border-subtle)]"
        }`}
      >
        {/* Cabeçalho compacto (mobile 1 linha + menu ⋯; desktop completo + Tela cheia) */}
        <header className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-1.5 pt-[calc(0.375rem+var(--codit-safe-top))] pl-[calc(0.5rem+var(--codit-safe-left))] pr-[calc(0.5rem+var(--codit-safe-right))] sm:px-4 sm:py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <LanguageIcon language={language} size={20} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="studio-modal-title"
                  className="font-display truncate text-sm font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-base"
                >
                  {title.trim() || editingProject?.title || t("studio.newProject")}
                </h2>
                {editingProject ? (
                  <span
                    role="status"
                    className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] leading-none sm:px-2 sm:text-[11px] ${
                      autoSaveStatus === "conflict"
                        ? "border-[var(--status-error)]/50 bg-[var(--status-error)]/10 text-[var(--status-error)]"
                        : autoSaveStatus === "saving"
                          ? "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                          : autoSaveStatus === "error"
                            ? "border-[var(--status-error)]/40 bg-[var(--status-error)]/10 text-[var(--status-error)]"
                            : autoSaveStatus === "dirty" || !title.trim()
                              ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              : "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]"
                    }`}
                  >
                    {autoSaveStatus === "saving"
                      ? t("studio.status.saving")
                      : autoSaveStatus === "conflict"
                        ? t("studio.status.conflict")
                        : autoSaveStatus === "error"
                          ? t("studio.status.error")
                          : autoSaveStatus === "dirty" || !title.trim()
                            ? t("studio.status.pending", { version: editingProject.version })
                            : t("studio.status.saved", { version: editingProject.version })}
                  </span>
                ) : (
                  <span className="hidden font-mono text-[11px] text-[var(--text-muted)] sm:inline">
                    {entryFile}
                  </span>
                )}
              </div>
            </div>
          </div>

          <input
            ref={importInputRef}
            type="file"
            multiple
            accept={acceptImportAttr}
            aria-label={t("studio.import.inputLabel")}
            onChange={(event) => void handleImportFilesChange(event)}
            className="hidden"
          />

          {/* Ações Mobile (< lg): Detalhes + Menu ⋯ */}
          <div className="relative flex shrink-0 items-center gap-1 lg:hidden">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setMobileDetailsOpen(true);
              }}
              aria-label={t("studio.details.open")}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
            >
              {t("studio.details.label")}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={t("studio.menu.more")}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-base text-[var(--text-primary)]"
            >
              ⋯
            </button>

            {mobileMenuOpen ? (
              <div
                role="menu"
                aria-label={t("studio.menu.label")}
                className="absolute right-0 top-12 z-[60] flex w-48 flex-col gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    importInputRef.current?.click();
                  }}
                  className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                >
                  {t("studio.import.files")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleExportProjectZip();
                  }}
                  className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                >
                  {t("studio.export.zip")}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setCodeImageOpen(true);
                  }}
                  className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                >
                  {t("share.code.menu")}
                </button>
                {appearance ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setEditorSettingsOpen((c) => !c);
                    }}
                    className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("studio.editorSettings")}
                  </button>
                ) : null}
                {editingProject && isOwner && userId ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setCollabModalOpen(true);
                      }}
                      className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                    >
                      {t("studio.collab.menu", { count: collaborators.length })}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleToggleHistory();
                      }}
                      className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                    >
                      {t("studio.history.full")}
                    </button>
                    {githubLink ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          setGitHubPushOpen(true);
                        }}
                        className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                      >
                        {t("studio.github.push")}
                      </button>
                    ) : null}
                  </>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleToggleFullscreen();
                  }}
                  className="min-h-11 rounded-md px-3 text-left font-mono text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                >
                  {isFullscreen ? t("studio.fullscreen.exit") : t("studio.fullscreen.enter")}
                </button>
              </div>
            ) : null}
          </div>

          {/* Ações Desktop (>= lg) */}
          <div className="hidden shrink-0 flex-wrap items-center gap-1.5 lg:flex">
            <button
              type="button"
              onClick={() => setQuickOpenVisible(true)}
              title={t("studio.quickOpen.title")}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {t("studio.quickOpen.label")}
              <kbd className="ml-1.5 rounded border border-[var(--border-subtle)] px-1 font-mono text-[11px] text-[var(--text-muted)]">
                Ctrl+P
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSearchVisible(true)}
              title={t("studio.search.title")}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t("studio.search.label")}
            </button>

            <div
              className="relative"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setProjectMenuOpen(false);
                }
              }}
            >
              <button
                type="button"
                onClick={() => setProjectMenuOpen((current) => !current)}
                aria-haspopup="menu"
                aria-expanded={projectMenuOpen}
                className={`inline-flex min-h-8 items-center justify-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  projectMenuOpen
                    ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {t("studio.projectMenu.label")}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className={`h-3.5 w-3.5 transition-transform ${projectMenuOpen ? "rotate-180" : ""}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {projectMenuOpen ? (
                <div
                  role="menu"
                  aria-label={t("studio.projectMenu.label")}
                  className="absolute left-0 top-10 z-[60] flex w-56 flex-col gap-0.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    title={t("studio.import.title")}
                    onClick={() => {
                      setProjectMenuOpen(false);
                      importInputRef.current?.click();
                    }}
                    className="flex min-h-9 w-full items-center rounded-md px-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:bg-[var(--bg-surface)]"
                  >
                    {t("studio.import.files")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    title={t("studio.export.title")}
                    onClick={() => {
                      setProjectMenuOpen(false);
                      void handleExportProjectZip();
                    }}
                    className="flex min-h-9 w-full items-center rounded-md px-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:bg-[var(--bg-surface)]"
                  >
                    {t("studio.export.zip")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProjectMenuOpen(false);
                      setCodeImageOpen(true);
                    }}
                    className="flex min-h-9 w-full items-center rounded-md px-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:bg-[var(--bg-surface)]"
                  >
                    {t("share.code.menu")}
                  </button>
                  {githubLink ? (
                    <button
                      type="button"
                      role="menuitem"
                      title={t("studio.github.title", { target: `${githubLink.repoFullName}@${githubLink.branch}` })}
                      onClick={() => {
                        setProjectMenuOpen(false);
                        setGitHubPushOpen(true);
                      }}
                      className="flex min-h-9 w-full items-center rounded-md px-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:bg-[var(--bg-surface)]"
                    >
                      {t("studio.github.push")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {appearance ? (
              <button
                type="button"
                onClick={() => setEditorSettingsOpen((current) => !current)}
                aria-expanded={editorSettingsOpen}
                title={t("studio.editorSettings.title")}
                className={`inline-flex min-h-8 items-center justify-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  editorSettingsOpen
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {t("studio.editor.label")}
              </button>
            ) : null}

            {editingProject && userId ? (
              <CollabPresenceBar
                isOwner={isOwner}
                isCollabActive={collab.isActive}
                status={collab.status}
                peers={collab.peers}
                currentUserId={userId}
                followedUserId={followedUserId}
                onToggleFollow={toggleFollow}
                ownerOnline={collab.ownerOnline}
                collaboratorCount={collaborators.length}
                lastOwnerSavedVersion={
                  collab.lastOwnerSavedVersion ?? editingProject.version
                }
                onOpenManageModal={
                  isOwner ? () => setCollabModalOpen(true) : undefined
                }
                onLeaveCollaboration={
                  isCollaboratorMode && onLeaveCollaboration
                    ? () => void onLeaveCollaboration()
                    : undefined
                }
              />
            ) : null}

            {editingProject &&
            isOwner &&
            autoSaveStatus === "conflict" &&
            onReloadProject ? (
              <button
                type="button"
                onClick={() => setConflictDialogOpen(true)}
                className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--status-error)]/50 bg-[var(--status-error)]/10 px-2.5 py-1 text-xs font-medium text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/20"
              >
                {t("studio.conflict.resolve")}
              </button>
            ) : editingProject && isOwner && userId ? (
              <button
                type="button"
                onClick={handleToggleHistory}
                aria-expanded={historyOpen}
                className={`inline-flex min-h-8 items-center justify-center rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  historyOpen
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                {t("studio.history.label")}
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={
                isFullscreen ? t("studio.fullscreen.exit") : t("studio.fullscreen.open")
              }
              title={
                isFullscreen
                  ? t("studio.fullscreen.exitTitle")
                  : t("studio.fullscreen.enterTitle")
              }
              className={`inline-flex min-h-8 items-center justify-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                isFullscreen
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              <span aria-hidden="true">{isFullscreen ? "⤢" : "⛶"}</span>
              <span>{isFullscreen ? t("studio.fullscreen.exitShort") : t("studio.fullscreen.enter")}</span>
            </button>

            <button
              type="button"
              onClick={requestClose}
              className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t("studio.close")}
            </button>
          </div>
        </header>

        {editorSettingsOpen && appearance ? (
          <ProjectStudioEditorSettingsBar
            editorPrefs={editorPrefs}
            onUpdateEditorPrefs={appearance.updateEditorPrefs}
            onClose={() => setEditorSettingsOpen(false)}
          />
        ) : null}

        {historyOpen && editingProject ? (
          <ProjectStudioVersionsDrawer
            editingProject={editingProject}
            versions={versions}
            loadingVersions={loadingVersions}
            restoringVersionId={restoringVersionId}
            comparingSnapshot={comparingSnapshot}
            versionDiffFiles={versionDiffFiles}
            diffFileIndex={diffFileIndex}
            isSaving={isSaving}
            onRefresh={() => void loadVersionHistory()}
            onClose={() => {
              setComparingSnapshot(null);
              setHistoryOpen(false);
            }}
            onCancelCompare={() => setComparingSnapshot(null)}
            onSelectDiffFileIndex={setDiffFileIndex}
            onOpenVersionDiff={handleOpenVersionDiff}
            onRestoreVersion={(snapshot) => void handleRestoreVersion(snapshot)}
            onTakeHunk={handleTakeHunk}
          />
        ) : null}

        {/* noValidate: o título fica oculto no celular e a validação nativa bloquearia o envio sem aviso. */}
        <form
          noValidate
          onSubmit={(event) => void handleFormSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          {/* Metadados visíveis inline somente no Desktop fora da tela cheia (no mobile abre via botão Detalhes) */}
          {!isFullscreen ? (
            <div className="hidden lg:block">
              <ProjectStudioMetadataBar
                {...metadataBarProps}
                showOptionalDetails={showOptionalDetails}
                onToggleOptionalDetails={() =>
                  setShowOptionalDetails((current) => !current)
                }
              />
            </div>
          ) : null}

          <GuidedChecklistPanel
            userId={userId}
            projectId={editingProject?.id ?? null}
            files={files}
          />

          <ProjectStudioEditorPane
            title={title}
            language={language}
            meta={meta}
            files={files}
            folders={folders}
            openTabs={openTabs}
            activeFile={activeFile}
            entryFile={entryFile}
            dirtyFiles={dirtyFiles}
            effectiveSourceCode={effectiveSourceCode}
            lineCount={lineCount}
            mobilePane={mobilePane}
            keyboardOpen={visualViewport.keyboardOpen}
            isFullscreen={isFullscreen}
            ideLayout={ideLayout}
            tabSize={editorPrefs.tabSize}
            autoSaveStatus={autoSaveStatus}
            projectVersion={editingProject?.version ?? null}
            canFormatCurrentEditor={canFormatCurrentEditor}
            isFormatting={isFormatting}
            runTrigger={runTrigger}
            startPaused={startPaused}
            runSessionId={`${sessionScope}:${MAIN_SOURCE}`}
            onOpenWindow={(kind) =>
              handleUpdateWorkspace((prev) => openWindow(prev, kind))
            }
            octopyDockOpen={ideLayout.rightOctopyOpen}
            octopyStudioTip={octopyStudioTip}
            octopyAssistant={renderOctopy()}
            readOnlyFiles={isCollaboratorMode}
            collabBindings={collab.bindings}
            followUserId={followedUserId}
            onFollowStop={stopFollowing}
            onSelectMobilePane={setMobilePane}
            onSelectFile={handleSelectFile}
            onCloseTab={handleCloseTab}
            onReorderTabs={handleReorderTabs}
            onUpdateFileContent={updateFileContent}
            onCreateFile={handleCreateFile}
            onCreateFolder={handleCreateFolder}
            onRenameFile={handleRenameFile}
            onDuplicateFile={handleDuplicateFile}
            onDeleteFile={handleDeleteFile}
            onDeleteFolder={handleDeleteFolder}
            onMoveFolder={handleMoveFolder}
            onSetEntryFile={setEntryFile}
            onUpdateIdeLayout={handleUpdateIdeLayout}
            onFormatCode={() => void handleFormatCurrentCode()}
            onRunPreview={handleRunPreviewNow}
            onSaveNow={() => void handleManualSave()}
            onToggleOctopyDock={() =>
              handleUpdateIdeLayout((prev) => ({
                ...prev,
                rightOctopyOpen: !prev.rightOctopyOpen,
              }))
            }
          />

          {titleError || error ? (
            <p
              role="alert"
              className="shrink-0 border-t border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-1.5 text-xs font-medium text-[var(--text-primary)]"
            >
              {titleError ?? error}
            </p>
          ) : null}

          {message ? (
            <p
              role="status"
              className="shrink-0 border-t border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-4 py-1.5 text-xs font-medium text-[var(--text-primary)]"
            >
              {message}
            </p>
          ) : null}

          {/* Rodapé compacto de 1 linha (mobile e desktop) */}
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-[calc(0.5rem+var(--codit-safe-left))] pr-[calc(0.5rem+var(--codit-safe-right))] sm:px-4 sm:py-2 ${
              visualViewport.keyboardOpen
                ? "pb-1.5"
                : "pb-[calc(0.375rem+var(--codit-safe-bottom))] sm:pb-2"
            }`}
          >
            <p className="hidden font-mono text-[11px] text-[var(--text-muted)] sm:block">
              {isCollaboratorMode
                ? t("studio.footer.collab")
                : t("studio.footer.files", { count: Object.keys(files).length, max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT })}
            </p>
            <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
              <button
                type="button"
                onClick={requestClose}
                className="inline-flex min-h-9 flex-1 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] sm:flex-none sm:px-4"
              >
                {t("studio.close")}
              </button>
              {isOwner ? (
                <button
                  type="submit"
                  disabled={isSaving || !isOnline}
                  className="inline-flex min-h-9 flex-1 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none sm:px-4"
                >
                  {isSaving
                    ? t("studio.save.saving")
                    : editingProject
                      ? t("studio.save.update", { version: editingProject.version })
                      : t("studio.save.create")}
                </button>
              ) : null}
            </div>
          </div>
        </form>

        {/* Folha/Modal de Detalhes do Projeto (Mobile) */}
        {mobileDetailsOpen ? (
          <ProjectStudioDetailsSheet
            dialogRef={mobileDetailsRef}
            titleError={titleError}
            onClose={() => setMobileDetailsOpen(false)}
          >
            <ProjectStudioMetadataBar
              {...metadataBarProps}
              showOptionalDetails={true}
              onToggleOptionalDetails={() => undefined}
            />
          </ProjectStudioDetailsSheet>
        ) : null}

        <WorkspaceWindowLayer
          workspace={workspace}
          sessionScope={sessionScope}
          language={language}
          sourceCode={effectiveSourceCode}
          projectFiles={files}
          entryFile={entryFile}
          projectTitle={title}
          runTrigger={runTrigger}
          startPaused={startPaused}
          onChange={handleUpdateWorkspace}
          projectScope={editingProject?.id ?? sessionScope}
          assistant={renderOctopy()}
        />

        {conflictDialogOpen && autoSaveStatus === "conflict" && onReloadProject ? (
          <ProjectConflictDialog
            onDownloadLocal={handleExportProjectZip}
            onReload={handleResolveConflictReload}
            onClose={() => setConflictDialogOpen(false)}
          />
        ) : null}

        <QuickOpenModal
          open={quickOpenVisible}
          filePaths={Object.keys(files)}
          entryFile={entryFile}
          activeFile={activeFile}
          onSelectFile={handleSelectFile}
          onClose={() => setQuickOpenVisible(false)}
        />

        <ProjectSearchModal
          open={searchVisible}
          files={files}
          canReplace={!isCollaboratorMode}
          onOpenFile={handleSelectFile}
          onReplaceAll={(nextFiles, replacements) => {
            commitFiles(nextFiles);
            setSearchVisible(false);
            emitAppToast({
              tone: "success",
              title: t("studio.replace.doneTitle"),
              detail: t("studio.replace.doneBody", { count: replacements }),
              durationMs: 2500,
            });
          }}
          onClose={() => setSearchVisible(false)}
        />

        {githubPushOpen && githubLink ? (
          <GitHubPushDialog
            link={githubLink}
            hasUnsavedChanges={hasUnsavedStudioChanges}
            isOnline={isOnline}
            onClose={() => setGitHubPushOpen(false)}
            onPushed={setGitHubLink}
          />
        ) : null}

        {editingProject && isOwner && userId ? (
          <ProjectCollaboratorsModal
            open={collabModalOpen}
            ownerId={userId}
            projectId={editingProject.id}
            projectTitle={title || editingProject.title}
            onClose={() => setCollabModalOpen(false)}
            onCollaboratorsChanged={setCollaborators}
            onCollaboratorRevoked={(targetUserId) =>
              collab.notifyCollaboratorRevoked(targetUserId)
            }
          />
        ) : null}

        <ConfirmDialog
          open={leaveConfirmOpen}
          title={t("studio.collab.unsharedTitle")}
          description={t("studio.collab.unsharedBody")}
          confirmLabel={t("studio.collab.unsharedLeave")}
          cancelLabel={t("studio.collab.unsharedStay")}
          destructive
          onConfirm={onClose}
          onCancel={() => setLeaveConfirmOpen(false)}
        />

        <CodeImageDialog
          open={codeImageOpen}
          onClose={() => setCodeImageOpen(false)}
          fileName={activeFile}
          code={files[activeFile] ?? ""}
          projectTitle={title || editingProject?.title || ""}
        />
      </div>
    </div>
  );
}

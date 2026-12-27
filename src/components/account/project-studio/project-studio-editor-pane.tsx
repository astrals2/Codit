"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type PointerEvent,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import type { WorkspaceWindowKind } from "@/modules/workspace/window-manager";
import {
  clampBottomHeight,
  clampFloatRect,
  clampSidebarWidth,
  type IdeLayoutPrefs,
  type PreviewDock,
} from "@/components/account/project-studio/ide-layout-prefs";
import { MobileCodeToolbar } from "@/components/account/project-studio/mobile-code-toolbar";
import {
  createSwipeTracker,
  resolveAdjacentTab,
  type SwipeDirection,
  type SwipeSample,
} from "@/modules/sandbox/tab-swipe-gesture";
import { ProjectFileExplorer } from "@/components/account/project-studio/project-file-explorer";
import { StudioAddMenu } from "@/components/account/project-studio/studio-add-menu";
import type { AutoSaveStatus } from "@/components/account/project-studio/project-studio-types";
import {
  SandboxCodeEditor,
  type EditorCursorPosition,
  type SandboxCodeEditorHandle,
} from "@/components/sandbox/sandbox-code-editor";
import { mapFilePathToEditorLanguage } from "@/components/sandbox/editor-language";
import { SandboxPreview } from "@/components/sandbox/sandbox-preview";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import {
  getLanguageMeta,
  hasConfiguredRunner,
} from "@/modules/sandbox/language-catalog";
import { SANDBOX_FILE_LIMITS } from "@/modules/sandbox/sandbox-files-config";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

type CollabBindingValue = NonNullable<
  ComponentProps<typeof SandboxCodeEditor>["collabBinding"]
>;

function MobileOctopySheet({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);
  useDialogA11y({ open: true, containerRef: ref, onClose });
  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/60 lg:hidden">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Octopy"
        className="flex h-[82dvh] w-full flex-col overflow-hidden rounded-t-xl border-t border-[var(--border-strong)] bg-[var(--bg-surface)] pb-[var(--codit-safe-bottom)] shadow-xl"
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
          <span className="flex items-center gap-2">
            <OctopyBadge
              size={22}
              variant="coding"
              className="shrink-0 rounded-md"
            />
            <span className="font-mono text-sm font-semibold text-[var(--octopy-accent-text)]">
              Octopy
            </span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("projectStudioEditorPane.closeOctopy")}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ProjectStudioEditorPaneProps {
  title: string;
  language: SandboxLanguage;
  meta: ReturnType<typeof getLanguageMeta>;
  files: Record<string, string>;
  folders: readonly string[];
  openTabs: readonly string[];
  activeFile: string;
  entryFile: string;
  dirtyFiles: ReadonlySet<string>;
  effectiveSourceCode: string;
  lineCount: number;
  mobilePane: "editor" | "preview";
  keyboardOpen: boolean;
  isFullscreen: boolean;
  ideLayout: IdeLayoutPrefs;
  tabSize: number;
  autoSaveStatus: AutoSaveStatus;
  projectVersion: number | null;
  canFormatCurrentEditor: boolean;
  isFormatting: boolean;
  runTrigger: number;
  startPaused: boolean;
  runSessionId: string;
  onOpenWindow: (kind: WorkspaceWindowKind) => void;
  octopyDockOpen: boolean;
  octopyStudioTip: string;
  /** Conversa com o Octopy exibida no painel lateral. */
  octopyAssistant: ReactNode;
  readOnlyFiles?: boolean;
  collabBindings: Record<string, CollabBindingValue> | null;
  followUserId: string | null;
  onFollowStop: () => void;
  onSelectMobilePane: (pane: "editor" | "preview") => void;
  onSelectFile: (filePath: string) => void;
  onCloseTab: (filePath: string) => void;
  onReorderTabs: (fromPath: string, toPath: string) => void;
  onUpdateFileContent: (filePath: string, content: string) => void;
  onCreateFile: (filePath: string) => string | null;
  onCreateFolder: (folderPath: string) => string | null;
  onRenameFile: (oldPath: string, newPath: string) => string | null;
  onDuplicateFile: (filePath: string) => string | null;
  onDeleteFile: (filePath: string) => string | null;
  onDeleteFolder: (folderPath: string) => string | null;
  onMoveFolder: (folderPath: string, newFolderPath: string) => string | null;
  onSetEntryFile: (filePath: string) => void;
  onUpdateIdeLayout: (
    updater: (prev: IdeLayoutPrefs) => IdeLayoutPrefs,
  ) => void;
  onFormatCode: () => void;
  onRunPreview: () => void;
  onSaveNow: () => void;
  onToggleOctopyDock: () => void;
}

function getShortFileName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

function getFileLanguageLabel(filePath: string, fallbackLabel: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".py")) return "Python";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "HTML";
  if (lower.endsWith(".css")) return "CSS";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "JavaScript";
  if (lower.endsWith(".ts")) return "TypeScript";
  if (lower.endsWith(".jsx") || lower.endsWith(".tsx")) return "React JSX";
  if (lower.endsWith(".json")) return "JSON";
  if (lower.endsWith(".sql")) return "SQL";
  if (lower.endsWith(".md")) return "Markdown";
  if (lower.endsWith(".txt")) return translateForScreen("status.text");
  return fallbackLabel;
}

export function ProjectStudioEditorPane({
  title,
  language,
  meta,
  files,
  folders,
  openTabs,
  activeFile,
  entryFile,
  dirtyFiles,
  effectiveSourceCode,
  lineCount,
  mobilePane,
  keyboardOpen,
  isFullscreen,
  ideLayout,
  tabSize,
  autoSaveStatus,
  projectVersion,
  canFormatCurrentEditor,
  isFormatting,
  runTrigger,
  startPaused,
  runSessionId,
  onOpenWindow,
  octopyDockOpen,
  octopyStudioTip,
  octopyAssistant,
  readOnlyFiles = false,
  collabBindings,
  followUserId,
  onFollowStop,
  onSelectMobilePane,
  onSelectFile,
  onCloseTab,
  onReorderTabs,
  onUpdateFileContent,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDuplicateFile,
  onDeleteFile,
  onDeleteFolder,
  onMoveFolder,
  onSetEntryFile,
  onUpdateIdeLayout,
  onFormatCode,
  onRunPreview,
  onSaveNow,
  onToggleOctopyDock,
}: ProjectStudioEditorPaneProps) {
  const { t } = useI18n();
  const localToolsEnabled = useFeatureFlag("localTools");
  const editorRef = useRef<SandboxCodeEditorHandle | null>(null);
  const [cursorPos, setCursorPos] = useState<EditorCursorPosition>({
    line: 1,
    col: 1,
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileOctopyOpen, setMobileOctopyOpen] = useState(false);
  // Depois de aberto, o painel fica montado para não perder a conversa.
  const [octopyWasOpen, setOctopyWasOpen] = useState(octopyDockOpen);
  if (octopyDockOpen && !octopyWasOpen) setOctopyWasOpen(true);
  const [draggingTab, setDraggingTab] = useState<string | null>(null);

  // Garante que o cursor fique visível quando o teclado abre no celular
  useEffect(() => {
    if (keyboardOpen && mobilePane === "editor") {
      const timer = window.setTimeout(() => {
        editorRef.current?.scrollCursorIntoView();
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [keyboardOpen, mobilePane]);

  const handleMobileRun = useCallback(() => {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
    onSelectMobilePane("preview");
    onRunPreview();
  }, [onRunPreview, onSelectMobilePane]);

  const switchAdjacentFile = useCallback(
    (direction: SwipeDirection) => {
      const target = resolveAdjacentTab(openTabs, activeFile, direction);
      if (target) onSelectFile(target);
    },
    [openTabs, activeFile, onSelectFile],
  );
  const readSwipeSample = (event: PointerEvent<HTMLDivElement>): SwipeSample => ({
    x: event.clientX,
    y: event.clientY,
    t: event.timeStamp,
    scrollLeft:
      event.currentTarget.querySelector<HTMLElement>(".cm-scroller")?.scrollLeft ?? 0,
  });
  const [swipeTracker] = useState(createSwipeTracker);
  const handleSwipeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") swipeTracker.down(readSwipeSample(event));
    else swipeTracker.cancel();
  };
  const handleSwipeMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const direction = swipeTracker.move(readSwipeSample(event));
    if (direction) switchAdjacentFile(direction);
  };
  const handleSwipeEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const direction = swipeTracker.up(readSwipeSample(event));
    if (direction) switchAdjacentFile(direction);
  };

  const handleStartSidebarResize = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = ideLayout.sidebarWidth;

      const onMove = (moveEvent: MouseEvent) => {
        const nextWidth = clampSidebarWidth(
          startWidth + (moveEvent.clientX - startX),
        );
        onUpdateIdeLayout((prev) => ({ ...prev, sidebarWidth: nextWidth }));
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [ideLayout.sidebarWidth, onUpdateIdeLayout],
  );

  const handleStartBottomResize = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      const startY = event.clientY;
      const startHeight = ideLayout.bottomHeight;

      const onMove = (moveEvent: MouseEvent) => {
        const nextHeight = clampBottomHeight(
          startHeight + (startY - moveEvent.clientY),
        );
        onUpdateIdeLayout((prev) => ({ ...prev, bottomHeight: nextHeight }));
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [ideLayout.bottomHeight, onUpdateIdeLayout],
  );

  const placement: Exclude<PreviewDock, "auto"> =
    ideLayout.previewDock === "auto"
      ? isFullscreen
        ? "bottom"
        : "right"
      : ideLayout.previewDock;

  const setDock = useCallback(
    (dock: PreviewDock) => {
      onUpdateIdeLayout((prev) => ({
        ...prev,
        previewDock: dock,
        bottomOpen: true,
      }));
    },
    [onUpdateIdeLayout],
  );

  const handleStartFloatDrag = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest("button")) return;
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const start = ideLayout.floatRect;
      const onMove = (e: MouseEvent) => {
        onUpdateIdeLayout((prev) => ({
          ...prev,
          floatRect: clampFloatRect({
            ...start,
            x: start.x + (e.clientX - startX),
            y: start.y + (e.clientY - startY),
          }),
        }));
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [ideLayout.floatRect, onUpdateIdeLayout],
  );

  const handleStartFloatResize = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startY = event.clientY;
      const start = ideLayout.floatRect;
      const onMove = (e: MouseEvent) => {
        onUpdateIdeLayout((prev) => ({
          ...prev,
          floatRect: clampFloatRect({
            ...start,
            width: start.width + (e.clientX - startX),
            height: start.height + (e.clientY - startY),
          }),
        }));
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [ideLayout.floatRect, onUpdateIdeLayout],
  );

  const activeContent = files[activeFile] ?? "";
  const activeCollabBinding =
    collabBindings?.[`file:${activeFile}`] ??
    (activeFile === entryFile ? (collabBindings?.["file:main"] ?? null) : null);
  const fileCount = Object.keys(files).length;
  const activeLangLabel = getFileLanguageLabel(activeFile, meta.label);
  const tabString = " ".repeat(Math.max(2, tabSize));

  const saveStatusText =
    autoSaveStatus === "saving"
      ? t("studio.status.saving")
      : autoSaveStatus === "conflict"
        ? t("studio.status.conflict")
        : autoSaveStatus === "error"
          ? t("projectStudioEditorPane.saveError")
          : projectVersion
            ? autoSaveStatus === "dirty"
              ? t("projectStudioEditorPane.vversionPending", { version: projectVersion })
              : t("projectStudioEditorPane.vversionSaved", { version: projectVersion })
            : t("projectStudioEditorPane.newProject");

  function handleTabDragStart(event: DragEvent<HTMLDivElement>, path: string) {
    setDraggingTab(path);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", path);
  }

  function handleTabDrop(event: DragEvent<HTMLDivElement>, targetPath: string) {
    event.preventDefault();
    const fromPath = draggingTab ?? event.dataTransfer.getData("text/plain");
    setDraggingTab(null);
    if (fromPath && fromPath !== targetPath) {
      onReorderTabs(fromPath, targetPath);
    }
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Barra de abas fixa Mobile (< lg): Arquivos | arquivo atual | Saída | Executar */}
      <div
        className="flex h-11 shrink-0 items-center justify-between gap-1 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 lg:hidden"
      >
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          aria-label={t("projectStudioEditorPane.openFileList")}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2.5 font-mono text-xs font-medium text-[var(--text-primary)] active:bg-[var(--bg-surface)]"
        >
          <span>{t("studio.files.title")}</span>
          <span className="rounded bg-[var(--bg-surface)] px-1 text-[11px] text-[var(--text-muted)]">
            {fileCount}
          </span>
        </button>

        <div
          role="tablist"
          aria-label={t("projectStudioEditorPane.mobileEditorNavigation")}
          className="flex min-w-0 flex-1 items-center justify-center gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "editor"}
            onClick={() => onSelectMobilePane("editor")}
            className={`inline-flex min-h-11 min-w-0 flex-1 items-center justify-center border-b-2 px-2 font-mono text-xs transition-colors ${
              mobilePane === "editor"
                ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-secondary)]"
            }`}
          >
            <span className="truncate">{getShortFileName(activeFile)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === "preview"}
            onClick={() => onSelectMobilePane("preview")}
            className={`inline-flex min-h-11 shrink-0 items-center justify-center border-b-2 px-3 font-mono text-xs transition-colors ${
              mobilePane === "preview"
                ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-secondary)]"
            }`}
          >
            {meta.supportsLivePreview ? "Preview" : t("studio.mobile.output")}
          </button>
        </div>

        {hasConfiguredRunner(language) ? (
          <button
            type="button"
            onClick={handleMobileRun}
            aria-label={t("commandPalette.runCode")}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-primary-fg)] active:bg-[var(--accent-primary-hover)]"
          >
            {t("studio.mobile.run")}
          </button>
        ) : null}
      </div>

      {/* Gaveta de Arquivos Mobile (< lg) */}
      {mobileDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("projectStudioEditorPane.projectFileExplorer")}
          className="fixed inset-0 z-[65] flex bg-black/60 lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileDrawerOpen(false);
            }
          }}
        >
          <div className="flex h-full w-[min(82vw,300px)] flex-col border-r border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl">
            <div className="flex min-h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
              <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                {t("projectStudioEditorPane.explorer")}
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label={t("projectStudioEditorPane.closeFileList")}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md font-mono text-sm text-[var(--text-secondary)]"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <ProjectFileExplorer
                files={files}
                folders={folders}
                activeFile={activeFile}
                entryFile={entryFile}
                dirtyFiles={dirtyFiles}
                readOnly={readOnlyFiles}
                onSelectFile={(filePath) => {
                  onSelectFile(filePath);
                  onSelectMobilePane("editor");
                  setMobileDrawerOpen(false);
                }}
                onCreateFile={onCreateFile}
                onCreateFolder={onCreateFolder}
                onRenameFile={onRenameFile}
                onDuplicateFile={onDuplicateFile}
                onDeleteFile={onDeleteFile}
                onDeleteFolder={onDeleteFolder}
                onMoveFolder={onMoveFolder}
                onSetEntryFile={onSetEntryFile}
              />
            </div>
          </div>
        </div>
      ) : null}

      {/* Área Principal IDE (Desktop 4 regiões / Mobile focado) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Região 1: Barra Lateral Esquerda (Explorador de Arquivos - Desktop) */}
        {ideLayout.sidebarOpen ? (
          <aside
            aria-label={t("projectStudioEditorPane.fileExplorer")}
            style={{ width: `${ideLayout.sidebarWidth}px` }}
            className="hidden min-h-0 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-elevated)] lg:flex"
          >
            <ProjectFileExplorer
              files={files}
              folders={folders}
              activeFile={activeFile}
              entryFile={entryFile}
              dirtyFiles={dirtyFiles}
              readOnly={readOnlyFiles}
              onSelectFile={onSelectFile}
              onCreateFile={onCreateFile}
              onCreateFolder={onCreateFolder}
              onRenameFile={onRenameFile}
              onDuplicateFile={onDuplicateFile}
              onDeleteFile={onDeleteFile}
              onDeleteFolder={onDeleteFolder}
              onMoveFolder={onMoveFolder}
              onSetEntryFile={onSetEntryFile}
            />
          </aside>
        ) : null}

        {/* Splitter vertical esquerdo */}
        {ideLayout.sidebarOpen ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("projectStudioEditorPane.resizeTheFileSidebar")}
            onMouseDown={handleStartSidebarResize}
            className="hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent-primary)]/50 lg:block"
          />
        ) : null}

        {/* Região Central + Saída (empilhada em Tela Cheia estilo VS Code, lado a lado no modal normal) */}
        <div
          className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${
            placement === "right" ? "flex-col lg:flex-row" : "flex-col"
          }`}
        >
          {/* Coluna Editor */}
          <div
            className={`min-h-0 min-w-0 flex-1 flex-col codit-code-surface bg-[var(--bg-code)] ${
              mobilePane === "editor" ? "flex" : "hidden lg:flex"
            }`}
          >
            {/* Barra de abas de arquivos abertos (Desktop) */}
            <div className="hidden h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 lg:flex">
              <div
                role="group"
                aria-label={t("projectStudioEditorPane.openFiles")}
                className="codit-no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
              >
                <button
                  type="button"
                  onClick={() =>
                    onUpdateIdeLayout((prev) => ({
                      ...prev,
                      sidebarOpen: !prev.sidebarOpen,
                    }))
                  }
                  title={t("projectStudioEditorPane.toggleFileExplorerCtrlB")}
                  aria-label={t("projectStudioEditorPane.toggleFileExplorer")}
                  aria-pressed={ideLayout.sidebarOpen}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {ideLayout.sidebarOpen ? "◧" : "▤"}
                </button>

                {openTabs.map((tabPath) => {
                  const selected = activeFile === tabPath;
                  const isDirty = dirtyFiles.has(tabPath);
                  const isEntry = entryFile === tabPath;
                  return (
                    <div
                      key={tabPath}
                      draggable
                      onDragStart={(e) => handleTabDragStart(e, tabPath)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleTabDrop(e, tabPath)}
                      className={`group inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs transition-colors ${
                        selected
                          ? "border-[var(--border-strong)] codit-code-surface bg-[var(--bg-code)] font-medium text-[var(--text-primary)]"
                          : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <button
                        type="button"
                        aria-current={selected ? "true" : undefined}
                        title={tabPath}
                        onClick={() => onSelectFile(tabPath)}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span>{getShortFileName(tabPath)}</span>
                        {isEntry ? (
                          <span
                            title={t("projectStudioEditorPane.mainFile")}
                            className="text-[11px] text-[var(--accent-primary)]"
                          >
                            ★
                          </span>
                        ) : null}
                        {isDirty ? (
                          <span
                            aria-label={t("profileCustom.unsaved")}
                            className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
                          />
                        ) : null}
                      </button>
                      {openTabs.length > 1 ? (
                        <button
                          type="button"
                          aria-label={t("projectStudioEditorPane.closeTabPath", { path: tabPath })}
                          onClick={(e) => {
                            e.stopPropagation();
                            onCloseTab(tabPath);
                          }}
                          className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  );
                })}

                <span className="ml-1 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                  {lineCount}L
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <StudioAddMenu
                  items={[
                    {
                      label: "Octopy",
                      hint: t("projectStudioEditorPane.aiAssistantInTheSidePanel"),
                      active: octopyDockOpen,
                      onSelect: onToggleOctopyDock,
                      wide: true,
                    },
                    ...(canFormatCurrentEditor
                      ? [
                          {
                            label: "Formatar",
                            hint: "Shift+Alt+F",
                            disabled: isFormatting,
                            onSelect: onFormatCode,
                          },
                        ]
                      : []),
                    {
                      label: t("projectStudioEditorPane.outputPanel"),
                      hint: "Ctrl+J",
                      active: ideLayout.bottomOpen,
                      onSelect: () =>
                        onUpdateIdeLayout((prev) => ({
                          ...prev,
                          bottomOpen: !prev.bottomOpen,
                        })),
                    },
                    {
                      label: t("projectStudioEditorPane.newConsole"),
                      hint: t("projectStudioEditorPane.inItsOwnWindow"),
                      onSelect: () => onOpenWindow("console"),
                      wide: true,
                    },
                    ...(meta.supportsLivePreview
                      ? [
                          {
                            label: t("projectStudioEditorPane.newPreview"),
                            hint: t("projectStudioEditorPane.inItsOwnWindow"),
                            onSelect: () => onOpenWindow("preview"),
                            wide: true,
                          },
                        ]
                      : []),
                    ...(isTauriDesktop() && localToolsEnabled
                      ? [
                          {
                            label: "Terminal",
                            hint: t("projectStudioEditorPane.yourComputerSShell"),
                            onSelect: () => onOpenWindow("terminal"),
                            wide: true,
                          },
                          {
                            label: "Agente local",
                            hint: t("projectStudioEditorPane.codexOrClaude"),
                            onSelect: () => onOpenWindow("agent"),
                            wide: true,
                          },
                        ]
                      : []),
                  ]}
                />

                {hasConfiguredRunner(language) ? (
                  <button
                    type="button"
                    title={t("projectStudioEditorPane.runNowCtrlEnterOrF5")}
                    onClick={onRunPreview}
                    className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                  >
                    {t("studio.mobile.run")}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Editor CodeMirror 6 montado sob demanda apenas para o arquivo ativo */}
            <div
              style={{ touchAction: "pan-y" }}
              onPointerDown={handleSwipeStart}
              onPointerMove={handleSwipeMove}
              onPointerUp={handleSwipeEnd}
              onPointerCancel={() => swipeTracker.cancel()}
              className="flex min-h-0 flex-1 flex-col overflow-hidden codit-code-surface bg-[var(--bg-code)] font-mono"
            >
              <SandboxCodeEditor
                ref={editorRef}
                key={activeFile}
                value={activeContent}
                language={mapFilePathToEditorLanguage(activeFile, language)}
                ariaLabel={t("projectStudioEditorPane.codeEditorFile", { file: activeFile })}
                minHeight="0px"
                collabBinding={activeCollabBinding}
                followUserId={followUserId}
                onFollowStop={onFollowStop}
                onChange={(nextVal) => onUpdateFileContent(activeFile, nextVal)}
                onRunShortcut={onRunPreview}
                onFormatShortcut={
                  canFormatCurrentEditor ? onFormatCode : undefined
                }
                onSaveShortcut={onSaveNow}
                onCursorChange={setCursorPos}
              />
            </div>

            {/* Barra de atalhos de símbolos acima do teclado (Mobile) */}
            <MobileCodeToolbar
              tabString={tabString}
              onInsertText={(text, offset) =>
                editorRef.current?.insertText(text, offset)
              }
              onMoveCursor={(dir) => editorRef.current?.moveCursor(dir)}
              onUndo={() => editorRef.current?.undo()}
              onRedo={() => editorRef.current?.redo()}
              onRun={handleMobileRun}
              onPreviousFile={
                resolveAdjacentTab(openTabs, activeFile, "previous")
                  ? () => switchAdjacentFile("previous")
                  : null
              }
              onNextFile={
                resolveAdjacentTab(openTabs, activeFile, "next")
                  ? () => switchAdjacentFile("next")
                  : null
              }
            />
          </div>

          {/* Splitter horizontal (painel de saída embaixo) */}
          {placement === "bottom" && ideLayout.bottomOpen ? (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t("projectStudioEditorPane.resizeTheOutputPanel")}
              onMouseDown={handleStartBottomResize}
              className="hidden h-1 shrink-0 cursor-row-resize bg-[var(--border-subtle)] transition-colors hover:bg-[var(--accent-primary)]/60 lg:block"
            />
          ) : null}

          {/* Região 3: Painel de Saída / Preview (embaixo, ao lado ou janela flutuante) */}
          <div
            style={
              {
                "--bh": `${ideLayout.bottomHeight}px`,
                "--fx": `${ideLayout.floatRect.x}px`,
                "--fy": `${ideLayout.floatRect.y}px`,
                "--fw": `${ideLayout.floatRect.width}px`,
                "--fh": `${ideLayout.floatRect.height}px`,
              } as CSSProperties
            }
            className={`min-h-0 min-w-0 flex-col border-[var(--border-subtle)] ${
              mobilePane === "preview" ? "flex flex-1" : "hidden"
            } ${
              !ideLayout.bottomOpen
                ? "lg:hidden"
                : placement === "bottom"
                  ? "lg:flex lg:h-[var(--bh)] lg:flex-none lg:shrink-0 lg:border-t"
                  : placement === "right"
                    ? "lg:flex lg:w-1/2 lg:flex-none lg:border-l"
                    : "lg:fixed lg:left-[var(--fx)] lg:top-[var(--fy)] lg:z-[70] lg:flex lg:h-[var(--fh)] lg:w-[var(--fw)] lg:flex-none lg:overflow-hidden lg:rounded-md lg:border lg:border-[var(--border-strong)] lg:bg-[var(--bg-surface)] lg:shadow-xl"
            }`}
          >
            {/* Barra do painel: arrastar (janela) e escolher posição */}
            <div
              onMouseDown={
                placement === "floating" ? handleStartFloatDrag : undefined
              }
              className={`hidden h-7 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 font-mono text-[11px] text-[var(--text-secondary)] lg:flex ${
                placement === "floating" ? "cursor-move select-none" : ""
              }`}
            >
              <span className="truncate">{t("projectStudioEditorPane.outputAndConsole")}</span>
              <div className="flex shrink-0 items-center gap-1">
                {(
                  [
                    ["bottom", t("projectStudioEditorPane.below")],
                    ["right", t("projectStudioEditorPane.sideBySide")],
                    ["floating", t("projectStudioEditorPane.window")],
                  ] as const
                ).map(([dock, label]) => (
                  <button
                    key={dock}
                    type="button"
                    aria-pressed={placement === dock}
                    onClick={() => setDock(dock)}
                    className={`rounded border px-1.5 py-0.5 transition-colors ${
                      placement === dock
                        ? "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        : "border-transparent hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label={t("projectStudioEditorPane.hideTheOutputPanel")}
                  onClick={() =>
                    onUpdateIdeLayout((prev) => ({
                      ...prev,
                      bottomOpen: false,
                    }))
                  }
                  className="rounded px-1.5 py-0.5 hover:text-[var(--text-primary)]"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <SandboxPreview
                embedded
                sessionId={runSessionId}
                language={language}
                sourceCode={effectiveSourceCode}
                projectFiles={files}
                entryFile={entryFile}
                projectTitle={title}
                runTrigger={runTrigger}
                startPaused={startPaused}
                isVisible={mobilePane === "preview" || ideLayout.bottomOpen}
              />
            </div>
            {placement === "floating" ? (
              <div
                role="separator"
                aria-label={t("projectStudioEditorPane.resizeTheOutputWindow")}
                onMouseDown={handleStartFloatResize}
                className="absolute bottom-0 right-0 hidden h-4 w-4 cursor-nwse-resize lg:block"
              />
            ) : null}
          </div>
        </div>
        {/* Painel lateral direito recolhível do Octopy (Desktop, nunca tapa o editor) */}
        {octopyDockOpen || octopyWasOpen ? (
          <aside
            aria-label={t("projectStudioEditorPane.octopyPanel")}
            className={`hidden w-80 shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
              octopyDockOpen ? "lg:flex" : ""
            }`}
          >
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
              <div className="flex items-center gap-2">
                <OctopyBadge
                  size={20}
                  variant="coding"
                  className="shrink-0 rounded-md"
                />
                <span className="font-mono text-xs font-semibold text-[var(--octopy-accent-text)]">
                  Octopy
                </span>
              </div>
              <button
                type="button"
                onClick={onToggleOctopyDock}
                aria-label={t("projectStudioEditorPane.collapseTheOctopyPanel")}
                className="rounded px-1.5 py-0.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                ✕
              </button>
            </div>
            {octopyAssistant}
          </aside>
        ) : null}
      </div>

      {/* Octopy no celular: a faixa abre a conversa em uma folha por cima do editor */}
      {!keyboardOpen ? (
        <button
          type="button"
          aria-label={t("projectStudioEditorPane.openOctopy")}
          aria-haspopup="dialog"
          onClick={() => setMobileOctopyOpen(true)}
          className="flex h-10 shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] border-l-2 border-l-[var(--octopy-accent)] bg-[var(--bg-surface)] px-2.5 text-left lg:hidden"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <OctopyBadge
              size={18}
              variant="coding"
              className="shrink-0 rounded"
            />
            <span className="truncate text-[11px] text-[var(--text-secondary)]">
              {octopyStudioTip}
            </span>
          </span>
          <span className="shrink-0 rounded-md bg-[var(--octopy-accent)]/15 px-2 py-1 text-[11px] font-semibold text-[var(--octopy-accent-text)]">
            {t("projectStudioEditorPane.ask")}
          </span>
        </button>
      ) : null}
      {mobileOctopyOpen ? (
        <MobileOctopySheet onClose={() => setMobileOctopyOpen(false)}>
          {octopyAssistant}
        </MobileOctopySheet>
      ) : null}

      {/* Região 4: Barra de status no rodapé (Desktop estilo VS Code) */}
      <footer
        aria-label={t("projectStudioEditorPane.editorStatusBar")}
        className="hidden h-6 shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 font-mono text-[11px] text-[var(--text-muted)] lg:flex"
      >
        <div className="flex items-center gap-3">
          <span className="text-[var(--text-primary)]">{activeLangLabel}</span>
          <span>
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
          <span>{t("projectStudioEditorPane.spaces")} {tabSize}</span>
          <span>
            {fileCount}/{SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT} arquivos
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span title={t("projectStudioEditorPane.mainFileToRun")}>★ {entryFile}</span>
          <span>{saveStatusText}</span>
        </div>
      </footer>
    </div>
  );
}

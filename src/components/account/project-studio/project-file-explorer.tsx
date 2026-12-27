"use client";

import {
  useMemo,
  useRef,
  useId,
  useState,
  type DragEvent,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  SANDBOX_FILE_LIMITS,
  validateProjectFilePath,
  validateProjectFolderPath,
} from "@/modules/sandbox/sandbox-files-config";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface TreeNode {
  name: string;
  path: string;
  type: "folder" | "file";
  children: TreeNode[];
}

function buildFileTree(
  filePaths: readonly string[],
  folders: readonly string[],
): TreeNode[] {
  const root: TreeNode[] = [];

  function ensureFolder(folderPath: string): TreeNode[] {
    const parts = folderPath.split("/").filter(Boolean);
    let currentList = root;
    let acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      let existing = currentList.find(
        (node) => node.type === "folder" && node.name === part,
      );
      if (!existing) {
        existing = { name: part, path: acc, type: "folder", children: [] };
        currentList.push(existing);
      }
      currentList = existing.children;
    }
    return currentList;
  }

  for (const folder of folders) {
    ensureFolder(folder);
  }

  for (const filePath of filePaths) {
    const parts = filePath.split("/");
    const fileName = parts[parts.length - 1] ?? filePath;
    const parentPath = parts.slice(0, -1).join("/");
    const targetList = parentPath ? ensureFolder(parentPath) : root;
    targetList.push({
      name: fileName,
      path: filePath,
      type: "file",
      children: [],
    });
  }

  function sortNodes(nodes: TreeNode[]): TreeNode[] {
    return nodes
      .map((node) =>
        node.type === "folder"
          ? { ...node, children: sortNodes(node.children) }
          : node,
      )
      .sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === "folder" ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
  }

  return sortNodes(root);
}

interface ProjectFileExplorerProps {
  files: Record<string, string>;
  folders: readonly string[];
  activeFile: string;
  entryFile: string;
  dirtyFiles?: ReadonlySet<string>;
  readOnly?: boolean;
  onSelectFile: (filePath: string) => void;
  onCreateFile: (filePath: string) => string | null;
  onCreateFolder: (folderPath: string) => string | null;
  onRenameFile: (oldPath: string, newPath: string) => string | null;
  onDuplicateFile: (filePath: string) => string | null;
  onDeleteFile: (filePath: string) => string | null;
  onDeleteFolder: (folderPath: string) => string | null;
  onMoveFolder: (folderPath: string, newFolderPath: string) => string | null;
  onSetEntryFile: (filePath: string) => void;
}

export function ProjectFileExplorer({
  files,
  folders,
  activeFile,
  entryFile,
  dirtyFiles,
  readOnly = false,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDuplicateFile,
  onDeleteFile,
  onDeleteFolder,
  onMoveFolder,
  onSetEntryFile,
}: ProjectFileExplorerProps) {
  const { t } = useI18n();
  const filePaths = useMemo(() => Object.keys(files), [files]);
  const fileCount = filePaths.length;
  const atFileLimit = fileCount >= SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT;

  const tree = useMemo(
    () => buildFileTree(filePaths, folders),
    [filePaths, folders],
  );

  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    () => new Set(),
  );
  const [creatingMode, setCreatingMode] = useState<
    { kind: "file" | "folder"; parentFolder: string } | null
  >(null);
  const createInputId = useId();
  const [createValue, setCreateValue] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);

  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const [contextMenu, setContextMenu] = useState<{
    path: string;
    type: "file" | "folder";
  } | null>(null);

  const longPressTimerRef = useRef<number | null>(null);

  const [dragNode, setDragNode] = useState<{
    path: string;
    type: "file" | "folder";
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [moveMenuPath, setMoveMenuPath] = useState<string | null>(null);

  const allFolders = useMemo(() => {
    const set = new Set<string>();
    function walk(nodes: TreeNode[]) {
      for (const node of nodes) {
        if (node.type === "folder") {
          set.add(node.path);
          walk(node.children);
        }
      }
    }
    walk(tree);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [tree]);

  function parentOf(path: string): string {
    const idx = path.lastIndexOf("/");
    return idx === -1 ? "" : path.slice(0, idx);
  }

  function baseName(path: string): string {
    const idx = path.lastIndexOf("/");
    return idx === -1 ? path : path.slice(idx + 1);
  }

  function canDropInto(
    source: { path: string; type: "file" | "folder" },
    destFolder: string,
  ): boolean {
    if (parentOf(source.path) === destFolder) return false;
    if (source.type === "folder") {
      if (destFolder === source.path) return false;
      if (destFolder.startsWith(`${source.path}/`)) return false;
    }
    return true;
  }

  function moveNodeTo(
    source: { path: string; type: "file" | "folder" },
    destFolder: string,
  ) {
    setContextMenu(null);
    setMoveMenuPath(null);
    if (!canDropInto(source, destFolder)) return;
    const name = baseName(source.path);
    const target = destFolder ? `${destFolder}/${name}` : name;
    const err =
      source.type === "file"
        ? onRenameFile(source.path, target)
        : onMoveFolder(source.path, target);
    setInlineError(err);
    if (!err && destFolder) {
      setCollapsedFolders((prev) => {
        if (!prev.has(destFolder)) return prev;
        const next = new Set(prev);
        next.delete(destFolder);
        return next;
      });
    }
  }

  function handleDragOverTarget(event: DragEvent, destFolder: string) {
    if (readOnly || !dragNode || !canDropInto(dragNode, destFolder)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (dropTarget !== destFolder) setDropTarget(destFolder);
  }

  function handleDropOnTarget(event: DragEvent, destFolder: string) {
    event.preventDefault();
    event.stopPropagation();
    const source = dragNode;
    setDragNode(null);
    setDropTarget(null);
    if (source) moveNodeTo(source, destFolder);
  }

  function toggleFolder(folderPath: string) {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  }

  function startCreate(kind: "file" | "folder", parentFolder = "") {
    if (kind === "file" && atFileLimit) {
      setInlineError(
        t("projectFileExplorer.thisProjectReachedTheLimitOf", { max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT }),
      );
      return;
    }
    setContextMenu(null);
    setRenamingPath(null);
    setInlineError(null);
    setCreatingMode({ kind, parentFolder });
    setCreateValue("");
  }

  // O explorador é renderizado dentro do <form> do estúdio. Formulários
  // aninhados são inválidos: o envio recarregava a página e nada era criado.
  // Por isso não usamos <form> aqui: Enter e o botão chamam estes handlers.
  function handleCreateSubmit(event?: FormEvent) {
    event?.preventDefault();
    if (!creatingMode) return;
    const raw = createValue.trim();
    const fullPath = creatingMode.parentFolder
      ? `${creatingMode.parentFolder}/${raw}`
      : raw;

    if (creatingMode.kind === "file") {
      const check = validateProjectFilePath(fullPath);
      if (!check.valid) {
        setInlineError(check.error ?? t("projectFileExplorer.invalidFileName"));
        return;
      }
      const err = onCreateFile(check.normalized);
      if (err) {
        setInlineError(err);
        return;
      }
    } else {
      const check = validateProjectFolderPath(fullPath);
      if (!check.valid) {
        setInlineError(check.error ?? t("projectFileExplorer.invalidFolderName"));
        return;
      }
      const err = onCreateFolder(check.normalized);
      if (err) {
        setInlineError(err);
        return;
      }
    }

    setCreatingMode(null);
    setCreateValue("");
    setInlineError(null);
  }

  function startRename(filePath: string) {
    setContextMenu(null);
    setCreatingMode(null);
    setInlineError(null);
    setRenamingPath(filePath);
    setRenameValue(filePath);
  }

  function handleRenameSubmit(event?: FormEvent) {
    event?.preventDefault();
    if (!renamingPath) return;
    const trimmed = renameValue.trim();
    if (trimmed === renamingPath) {
      setRenamingPath(null);
      return;
    }
    const err = onRenameFile(renamingPath, trimmed);
    if (err) {
      setInlineError(err);
      return;
    }
    setRenamingPath(null);
    setInlineError(null);
  }

  function handleNodeContextMenu(
    event: MouseEvent,
    node: TreeNode,
  ) {
    if (readOnly) return;
    event.preventDefault();
    setContextMenu((current) =>
      current?.path === node.path
        ? null
        : { path: node.path, type: node.type },
    );
  }

  function handleTouchStart(node: TreeNode) {
    if (readOnly) return;
    longPressTimerRef.current = window.setTimeout(() => {
      setContextMenu({ path: node.path, type: node.type });
    }, 520);
  }

  function cancelTouchLongPress() {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }

  function renderNodes(nodes: TreeNode[], depth: number) {
    return nodes.map((node) => {
      const isFolder = node.type === "folder";
      const isCollapsed = collapsedFolders.has(node.path);
      const isActive = !isFolder && activeFile === node.path;
      const isEntry = !isFolder && entryFile === node.path;
      const isDirty = !isFolder && Boolean(dirtyFiles?.has(node.path));
      const isMenuOpen = contextMenu?.path === node.path;
      const isRenaming = !isFolder && renamingPath === node.path;

      return (
        <div key={node.path}>
          {isRenaming ? (
            <div
              className="flex items-center gap-1 px-2 py-1"
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              <input
                type="text"
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleRenameSubmit();
                  } else if (e.key === "Escape") {
                    setRenamingPath(null);
                    setInlineError(null);
                  }
                }}
                enterKeyHint="done"
                aria-label={t("studio.files.renameName", { name: node.name })}
                className="min-h-8 min-w-0 flex-1 rounded border border-[var(--accent-primary)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleRenameSubmit()}
                className="min-h-8 rounded bg-[var(--accent-primary)] px-2 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]"
              >
                OK
              </button>
            </div>
          ) : (
            <div
              draggable={!readOnly}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", node.path);
                setDragNode({ path: node.path, type: node.type });
              }}
              onDragEnd={() => {
                setDragNode(null);
                setDropTarget(null);
              }}
              onDragOver={
                isFolder
                  ? (e) => handleDragOverTarget(e, node.path)
                  : (e) => handleDragOverTarget(e, parentOf(node.path))
              }
              onDrop={
                isFolder
                  ? (e) => handleDropOnTarget(e, node.path)
                  : (e) => handleDropOnTarget(e, parentOf(node.path))
              }
              onContextMenu={(e) => handleNodeContextMenu(e, node)}
              onTouchStart={() => handleTouchStart(node)}
              onTouchEnd={cancelTouchLongPress}
              onTouchMove={cancelTouchLongPress}
              className={`group flex min-h-9 items-center justify-between gap-1 rounded-md pr-1 transition-colors ${
                isFolder && dropTarget === node.path
                  ? "bg-[var(--accent-soft)] outline outline-1 outline-[var(--accent-primary)]"
                  : ""
              } ${
                isActive
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              }`}
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
            >
              <button
                type="button"
                onClick={() => {
                  setContextMenu(null);
                  if (isFolder) {
                    toggleFolder(node.path);
                  } else {
                    onSelectFile(node.path);
                  }
                }}
                className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 py-1 text-left font-mono text-xs"
              >
                <span aria-hidden="true" className="shrink-0 text-[11px] opacity-75">
                  {isFolder ? (isCollapsed ? "▸" : "▾") : "·"}
                </span>
                <span className="truncate">{node.name}</span>
                {isEntry ? (
                  <span
                    role="img"
                    aria-label={t("projectStudioEditorPane.mainFile")}
                    title={t("projectStudioEditorPane.mainFile")}
                    className="shrink-0 px-1 py-px text-[11px] font-semibold leading-4"
                  >
                    ★
                  </span>
                ) : null}
                {isDirty ? (
                  <span
                    aria-label={t("profileCustom.unsaved")}
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                  />
                ) : null}
              </button>

              {!readOnly ? (
                <button
                  type="button"
                  aria-label={t("projectFileExplorer.actionsForName", { name: node.name })}
                  aria-expanded={isMenuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setContextMenu((current) =>
                      current?.path === node.path
                        ? null
                        : { path: node.path, type: node.type },
                    );
                  }}
                  className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded text-xs text-[var(--text-muted)] opacity-80 hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] lg:opacity-0 lg:group-hover:opacity-100 lg:focus:opacity-100"
                >
                  ⋮
                </button>
              ) : null}
            </div>
          )}

          {isMenuOpen && !readOnly ? (
            <div
              role="menu"
              aria-label={t("projectFileExplorer.optionsForName", { name: node.name })}
              className="mx-2 my-1 flex flex-col gap-0.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-sm"
            >
              {isFolder ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => startCreate("file", node.path)}
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("projectFileExplorer.newFileHere")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    aria-expanded={moveMenuPath === node.path}
                    onClick={() =>
                      setMoveMenuPath((cur) => (cur === node.path ? null : node.path))
                    }
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("projectFileExplorer.moveTo")}
                  </button>
                  {moveMenuPath === node.path ? (
                    <div className="mx-1 mb-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
                      {["", ...allFolders]
                        .filter((dest) =>
                          canDropInto({ path: node.path, type: node.type }, dest),
                        )
                        .map((dest) => (
                          <button
                            key={dest || "__root__"}
                            type="button"
                            onClick={() =>
                              moveNodeTo({ path: node.path, type: node.type }, dest)
                            }
                            className="min-h-8 truncate rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                          >
                            {dest ? `${dest}/` : t("projectFileExplorer.projectRoot")}
                          </button>
                        ))}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      const err = onDeleteFolder(node.path);
                      if (err) setInlineError(err);
                    }}
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--status-error)] hover:bg-[var(--status-error)]/10"
                  >
                    {t("projectFileExplorer.deleteFolder")}
                  </button>
                </>
              ) : (
                <>
                  {!isEntry ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setContextMenu(null);
                        onSetEntryFile(node.path);
                      }}
                      className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--accent-primary)] hover:bg-[var(--bg-surface)]"
                    >
                      {t("studio.files.setEntry")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => startRename(node.path)}
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("studio.files.rename")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      const err = onDuplicateFile(node.path);
                      if (err) setInlineError(err);
                    }}
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("studio.files.duplicate")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    aria-expanded={moveMenuPath === node.path}
                    onClick={() =>
                      setMoveMenuPath((cur) => (cur === node.path ? null : node.path))
                    }
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  >
                    {t("projectFileExplorer.moveTo")}
                  </button>
                  {moveMenuPath === node.path ? (
                    <div className="mx-1 mb-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
                      {["", ...allFolders]
                        .filter((dest) =>
                          canDropInto({ path: node.path, type: node.type }, dest),
                        )
                        .map((dest) => (
                          <button
                            key={dest || "__root__"}
                            type="button"
                            onClick={() =>
                              moveNodeTo({ path: node.path, type: node.type }, dest)
                            }
                            className="min-h-8 truncate rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                          >
                            {dest ? `${dest}/` : t("projectFileExplorer.projectRoot")}
                          </button>
                        ))}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContextMenu(null);
                      const err = onDeleteFile(node.path);
                      if (err) setInlineError(err);
                    }}
                    className="min-h-8 rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--status-error)] hover:bg-[var(--status-error)]/10"
                  >
                    {t("studio.files.delete")}
                  </button>
                </>
              )}
            </div>
          ) : null}

          {isFolder && !isCollapsed && node.children.length > 0 ? (
            <div>{renderNodes(node.children, depth + 1)}</div>
          ) : null}
        </div>
      );
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-elevated)]">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <div className="min-w-0">
          <span className="block truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
            {t("studio.files.title")}
          </span>
          <span
            className={`font-mono text-[11px] ${
              atFileLimit ? "text-[var(--status-error)]" : "text-[var(--text-muted)]"
            }`}
          >
            {fileCount}/{SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT} arquivos
          </span>
        </div>

        {!readOnly ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => startCreate("file", "")}
              title={
                atFileLimit
                  ? t("projectFileExplorer.limitOfMaxFilesReached", { max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT })
                  : t("studio.files.newFile")
              }
              aria-label={t("studio.files.newFile")}
              className="inline-flex min-h-8 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
            >
              {t("projectFileExplorer.file")}
            </button>
            <button
              type="button"
              onClick={() => startCreate("folder", "")}
              title={t("studio.files.newFolder")}
              aria-label={t("studio.files.newFolder")}
              className="inline-flex min-h-8 items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 font-mono text-[11px] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t("projectFileExplorer.folder")}
            </button>
          </div>
        ) : null}
      </div>

      {creatingMode ? (
        <div
          className="shrink-0 space-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
        >
          <label
            htmlFor={createInputId}
            className="block font-mono text-[11px] text-[var(--text-muted)]"
          >
            {creatingMode.kind === "file"
              ? creatingMode.parentFolder
                ? t("projectFileExplorer.newFileInFolder", { folder: creatingMode.parentFolder })
                : t("projectFileExplorer.newFileEGUtilsPy")
              : t("projectFileExplorer.newFolderEGSrcOr")}
          </label>
          <div className="flex gap-1">
            <input
              id={createInputId}
              type="text"
              autoFocus
              value={createValue}
              onChange={(e) => {
                setCreateValue(e.target.value);
                setInlineError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCreateSubmit();
                } else if (e.key === "Escape") {
                  setCreatingMode(null);
                  setInlineError(null);
                }
              }}
              enterKeyHint="done"
              placeholder={creatingMode.kind === "file" ? "utils.py" : "src"}
              className="min-h-8 min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleCreateSubmit()}
              className="min-h-8 shrink-0 rounded bg-[var(--accent-primary)] px-2.5 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]"
            >
              {t("classroom.create")}
            </button>
          </div>
        </div>
      ) : null}

      {inlineError ? (
        <div
          role="alert"
          className="shrink-0 border-b border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-2.5 py-1.5 font-mono text-[11px] text-[var(--status-error)]"
        >
          {inlineError}
        </div>
      ) : null}

      <div
        onDragOver={(e) => handleDragOverTarget(e, "")}
        onDrop={(e) => handleDropOnTarget(e, "")}
        className={`min-h-0 flex-1 overflow-y-auto p-1.5 ${
          dragNode && dropTarget === ""
            ? "outline outline-1 -outline-offset-2 outline-[var(--accent-primary)]"
            : ""
        }`}
      >
        {renderNodes(tree, 0)}
      </div>
    </div>
  );
}

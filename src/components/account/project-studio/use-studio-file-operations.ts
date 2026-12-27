"use client";

import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import {
  getTotalFilesLength,
  SANDBOX_FILE_LIMITS,
  type SandboxProjectFiles,
} from "@/modules/sandbox/sandbox-files";
import {
  validateProjectFilePath,
  validateProjectFolderPath,
} from "@/modules/sandbox/sandbox-files-config";

function buildDuplicatePath(
  filePath: string,
  existingFiles: Record<string, string>,
): string | null {
  const lastSlash = filePath.lastIndexOf("/");
  const dir = lastSlash >= 0 ? filePath.slice(0, lastSlash) : "";
  const base = lastSlash >= 0 ? filePath.slice(lastSlash + 1) : filePath;
  const dotIdx = base.lastIndexOf(".");
  const stem = dotIdx > 0 ? base.slice(0, dotIdx) : base;
  const ext = dotIdx > 0 ? base.slice(dotIdx) : "";

  for (let i = 1; i <= 30; i += 1) {
    const suffix = i === 1 ? "_copia" : `_copia_${i}`;
    const candidateBase = `${stem}${suffix}${ext}`;
    const candidate = dir ? `${dir}/${candidateBase}` : candidateBase;
    if (
      !Object.prototype.hasOwnProperty.call(existingFiles, candidate) &&
      validateProjectFilePath(candidate).valid
    ) {
      return candidate;
    }
  }
  return null;
}

interface UseStudioFileOperationsParams {
  files: SandboxProjectFiles;
  activeFile: string;
  entryFile: string;
  setFiles: Dispatch<SetStateAction<SandboxProjectFiles>>;
  setFolders: Dispatch<SetStateAction<string[]>>;
  setOpenTabs: Dispatch<SetStateAction<string[]>>;
  setActiveFile: Dispatch<SetStateAction<string>>;
  setEntryFile: Dispatch<SetStateAction<string>>;
}

/** CRUD de arquivos e pastas do estúdio; cada operação devolve a mensagem de erro ou null. */
export function useStudioFileOperations({
  files,
  activeFile,
  entryFile,
  setFiles,
  setFolders,
  setOpenTabs,
  setActiveFile,
  setEntryFile,
}: UseStudioFileOperationsParams) {
  const handleCreateFile = useCallback(
    (rawPath: string): string | null => {
      const check = validateProjectFilePath(rawPath);
      if (!check.valid) {
        return check.error ?? translateForScreen("studio.files.invalidName");
      }
      const normalized = check.normalized;
      if (
        Object.keys(files).length >= SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT
      ) {
        return translateForScreen("studio.files.limit", { max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT });
      }
      const duplicate = Object.keys(files).some(
        (key) => key.toLowerCase() === normalized.toLowerCase(),
      );
      if (duplicate) {
        return translateForScreen("studio.files.exists", { name: normalized });
      }
      setFiles((prev) => ({ ...prev, [normalized]: "" }));
      setOpenTabs((prev) =>
        prev.includes(normalized) ? prev : [...prev, normalized],
      );
      setActiveFile(normalized);
      return null;
    },
    [files, setFiles, setOpenTabs, setActiveFile],
  );

  const handleCreateFolder = useCallback(
    (rawPath: string): string | null => {
      const check = validateProjectFolderPath(rawPath);
      if (!check.valid) {
        return check.error ?? translateForScreen("studio.files.invalidFolder");
      }
      const normalized = check.normalized;
      setFolders((prev) =>
        prev.includes(normalized) ? prev : [...prev, normalized],
      );
      return null;
    },
    [setFolders],
  );

  const handleRenameFile = useCallback(
    (oldPath: string, rawNewPath: string): string | null => {
      const check = validateProjectFilePath(rawNewPath);
      if (!check.valid) {
        return check.error ?? translateForScreen("studio.files.invalidName");
      }
      const newPath = check.normalized;
      if (newPath === oldPath) return null;
      const collision = Object.keys(files).some(
        (k) => k !== oldPath && k.toLowerCase() === newPath.toLowerCase(),
      );
      if (collision) {
        return translateForScreen("studio.files.exists", { name: newPath });
      }
      setFiles((prev) => {
        const next: SandboxProjectFiles = {};
        for (const [k, v] of Object.entries(prev)) {
          next[k === oldPath ? newPath : k] = v;
        }
        return next;
      });
      setOpenTabs((prev) => prev.map((t) => (t === oldPath ? newPath : t)));
      if (activeFile === oldPath) {
        setActiveFile(newPath);
      }
      if (entryFile === oldPath) {
        setEntryFile(newPath);
      }
      return null;
    },
    [
      files,
      activeFile,
      entryFile,
      setFiles,
      setOpenTabs,
      setActiveFile,
      setEntryFile,
    ],
  );

  const handleMoveFolder = useCallback(
    (folderPath: string, rawNewPath: string): string | null => {
      const check = validateProjectFolderPath(rawNewPath);
      if (!check.valid) {
        return check.error ?? translateForScreen("studio.files.invalidDestination");
      }
      const newPath = check.normalized;
      if (newPath === folderPath) return null;
      if (newPath.startsWith(`${folderPath}/`)) {
        return translateForScreen("studio.files.folderInsideItself");
      }
      const oldPrefix = `${folderPath}/`;
      const remap = (p: string): string =>
        p === folderPath
          ? newPath
          : p.startsWith(oldPrefix)
            ? `${newPath}/${p.slice(oldPrefix.length)}`
            : p;
      const nextKeys = Object.keys(files).map(remap);
      const lowered = new Set<string>();
      for (const key of nextKeys) {
        const low = key.toLowerCase();
        if (lowered.has(low)) {
          return translateForScreen("studio.files.exists", { name: newPath });
        }
        lowered.add(low);
      }
      for (const key of nextKeys) {
        const fileCheck = validateProjectFilePath(key);
        if (!fileCheck.valid) {
          return fileCheck.error ?? translateForScreen("studio.files.invalidDestination");
        }
      }
      setFiles((prev) => {
        const next: SandboxProjectFiles = {};
        for (const [k, v] of Object.entries(prev)) {
          next[remap(k)] = v;
        }
        return next;
      });
      setFolders((prev) => {
        const mapped = prev.map(remap);
        return mapped.includes(newPath) ? mapped : [...mapped, newPath];
      });
      setOpenTabs((prev) => prev.map(remap));
      setActiveFile((prev) => remap(prev));
      setEntryFile((prev) => remap(prev));
      return null;
    },
    [files, setFiles, setFolders, setOpenTabs, setActiveFile, setEntryFile],
  );

  const handleDuplicateFile = useCallback(
    (filePath: string): string | null => {
      if (
        Object.keys(files).length >= SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT
      ) {
        return translateForScreen("studio.files.limit", { max: SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT });
      }
      const content = files[filePath] ?? "";
      if (
        getTotalFilesLength(files) + content.length >
        SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS
      ) {
        return translateForScreen("studio.files.charLimit", {
          max: SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS.toLocaleString(readScreenLocale()),
        });
      }
      const nextPath = buildDuplicatePath(filePath, files);
      if (!nextPath) {
        return translateForScreen("studio.files.noCopyName");
      }
      setFiles((prev) => ({ ...prev, [nextPath]: content }));
      setOpenTabs((prev) => [...prev, nextPath]);
      setActiveFile(nextPath);
      return null;
    },
    [files, setFiles, setOpenTabs, setActiveFile],
  );

  const handleDeleteFile = useCallback(
    (filePath: string): string | null => {
      const keys = Object.keys(files);
      if (keys.length <= 1) {
        return "O projeto precisa manter pelo menos 1 arquivo.";
      }
      const remaining = keys.filter((k) => k !== filePath);
      setFiles((prev) => {
        const next = { ...prev };
        delete next[filePath];
        return next;
      });
      setOpenTabs((prev) => {
        const filtered = prev.filter((t) => t !== filePath);
        return filtered.length > 0 ? filtered : [remaining[0]!];
      });
      if (activeFile === filePath) {
        setActiveFile(remaining[0]!);
      }
      if (entryFile === filePath) {
        setEntryFile(remaining[0]!);
      }
      return null;
    },
    [
      files,
      activeFile,
      entryFile,
      setFiles,
      setOpenTabs,
      setActiveFile,
      setEntryFile,
    ],
  );

  const handleDeleteFolder = useCallback(
    (folderPath: string): string | null => {
      const prefix = `${folderPath}/`;
      const keys = Object.keys(files);
      const remaining = keys.filter((k) => !k.startsWith(prefix));
      if (remaining.length === 0) {
        return translateForScreen("studio.files.keepOne");
      }
      setFolders((prev) =>
        prev.filter((f) => f !== folderPath && !f.startsWith(prefix)),
      );
      if (remaining.length < keys.length) {
        setFiles((prev) => {
          const next: SandboxProjectFiles = {};
          for (const k of remaining) {
            next[k] = prev[k] ?? "";
          }
          return next;
        });
        setOpenTabs((prev) => {
          const filtered = prev.filter((t) => !t.startsWith(prefix));
          return filtered.length > 0 ? filtered : [remaining[0]!];
        });
        if (activeFile.startsWith(prefix)) {
          setActiveFile(remaining[0]!);
        }
        if (entryFile.startsWith(prefix)) {
          setEntryFile(remaining[0]!);
        }
      }
      return null;
    },
    [
      files,
      activeFile,
      entryFile,
      setFiles,
      setFolders,
      setOpenTabs,
      setActiveFile,
      setEntryFile,
    ],
  );

  return {
    handleCreateFile,
    handleCreateFolder,
    handleRenameFile,
    handleMoveFolder,
    handleDuplicateFile,
    handleDeleteFile,
    handleDeleteFolder,
  };
}

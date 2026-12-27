import type {
  SandboxLanguage,
  SandboxProjectFilesJson,
} from "@/lib/supabase/database.types";
import {
  resolveProjectFiles,
  type SandboxProjectFiles,
} from "@/modules/sandbox/sandbox-files";

export type DiffLineType = "unchanged" | "added" | "removed";

export interface DiffLine {
  type: DiffLineType;
  oldLineNumber: number | null;
  newLineNumber: number | null;
  content: string;
}

export interface FileDiffResult {
  fileName: string;
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  hasChanges: boolean;
}

const MAX_LCS_CELLS = 400_000;

function splitLines(text: string): string[] {
  if (text === "") {
    return [];
  }
  return text.replace(/\r\n/g, "\n").split("\n");
}

/**
 * Calcula diff linha a linha entre `beforeText` (versão atual) e `afterText`
 * (snapshot alvo da restauração). Usa LCS com recorte de prefixo/sufixo comum
 * e fallback seguro para arquivos muito grandes.
 */
export function computeLineDiff(
  beforeText: string,
  afterText: string,
): DiffLine[] {
  const beforeLines = splitLines(beforeText);
  const afterLines = splitLines(afterText);

  let prefixLen = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (
    prefixLen < minLen &&
    beforeLines[prefixLen] === afterLines[prefixLen]
  ) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    beforeLines[beforeLines.length - 1 - suffixLen] ===
      afterLines[afterLines.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const result: DiffLine[] = [];

  for (let i = 0; i < prefixLen; i += 1) {
    result.push({
      type: "unchanged",
      oldLineNumber: i + 1,
      newLineNumber: i + 1,
      content: beforeLines[i]!,
    });
  }

  const midBefore = beforeLines.slice(prefixLen, beforeLines.length - suffixLen);
  const midAfter = afterLines.slice(prefixLen, afterLines.length - suffixLen);

  const m = midBefore.length;
  const n = midAfter.length;

  if (m === 0 && n === 0) {
    // nada no meio
  } else if (m * n > MAX_LCS_CELLS) {
    for (let i = 0; i < m; i += 1) {
      result.push({
        type: "removed",
        oldLineNumber: prefixLen + i + 1,
        newLineNumber: null,
        content: midBefore[i]!,
      });
    }
    for (let j = 0; j < n; j += 1) {
      result.push({
        type: "added",
        oldLineNumber: null,
        newLineNumber: prefixLen + j + 1,
        content: midAfter[j]!,
      });
    }
  } else {
    const stride = n + 1;
    const dp = new Uint32Array((m + 1) * stride);

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midBefore[i] === midAfter[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)]! + 1;
        } else {
          const down = dp[(i + 1) * stride + j]!;
          const right = dp[i * stride + (j + 1)]!;
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midBefore[i] === midAfter[j]) {
        result.push({
          type: "unchanged",
          oldLineNumber: prefixLen + i + 1,
          newLineNumber: prefixLen + j + 1,
          content: midBefore[i]!,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + (j + 1)]!) {
        result.push({
          type: "removed",
          oldLineNumber: prefixLen + i + 1,
          newLineNumber: null,
          content: midBefore[i]!,
        });
        i += 1;
      } else {
        result.push({
          type: "added",
          oldLineNumber: null,
          newLineNumber: prefixLen + j + 1,
          content: midAfter[j]!,
        });
        j += 1;
      }
    }

    while (i < m) {
      result.push({
        type: "removed",
        oldLineNumber: prefixLen + i + 1,
        newLineNumber: null,
        content: midBefore[i]!,
      });
      i += 1;
    }

    while (j < n) {
      result.push({
        type: "added",
        oldLineNumber: null,
        newLineNumber: prefixLen + j + 1,
        content: midAfter[j]!,
      });
      j += 1;
    }
  }

  for (let k = 0; k < suffixLen; k += 1) {
    const oldIdx = beforeLines.length - suffixLen + k;
    const newIdx = afterLines.length - suffixLen + k;
    result.push({
      type: "unchanged",
      oldLineNumber: oldIdx + 1,
      newLineNumber: newIdx + 1,
      content: beforeLines[oldIdx]!,
    });
  }

  return result;
}

export function buildFileDiffResult(
  fileName: string,
  beforeText: string,
  afterText: string,
): FileDiffResult {
  const lines = computeLineDiff(beforeText, afterText);
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (const line of lines) {
    if (line.type === "added") {
      added += 1;
    } else if (line.type === "removed") {
      removed += 1;
    } else {
      unchanged += 1;
    }
  }

  return {
    fileName,
    lines,
    added,
    removed,
    unchanged,
    hasChanges: added > 0 || removed > 0,
  };
}

export function computeProjectVersionDiff(
  current: {
    language: SandboxLanguage;
    sourceCode: string;
    files?: SandboxProjectFiles | null;
  },
  snapshot: {
    primary_language: SandboxLanguage;
    source_code: string;
    files?: SandboxProjectFilesJson | null;
  },
): FileDiffResult[] {
  const currentFiles =
    current.files && Object.keys(current.files).length > 0
      ? current.files
      : resolveProjectFiles(current.language, current.sourceCode, null);
  const snapshotFiles = resolveProjectFiles(
    snapshot.primary_language,
    snapshot.source_code,
    snapshot.files ?? null,
  );

  const PRIORITY_ORDER = ["index.html", "styles.css", "script.js"];
  const allPaths = Array.from(
    new Set([...Object.keys(currentFiles), ...Object.keys(snapshotFiles)]),
  ).sort((a, b) => {
    const idxA = PRIORITY_ORDER.indexOf(a);
    const idxB = PRIORITY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  return allPaths.map((filePath) =>
    buildFileDiffResult(
      filePath,
      currentFiles[filePath] ?? "",
      snapshotFiles[filePath] ?? "",
    ),
  );
}

/** Índice da primeira linha de cada trecho alterado, na ordem em que aparecem. */
export function findHunkStarts(lines: readonly DiffLine[]): number[] {
  return lines.flatMap((line, index) =>
    line.type !== "unchanged" && (lines[index - 1]?.type ?? "unchanged") === "unchanged"
      ? [index]
      : [],
  );
}

/** Texto atual de onde o diff saiu, com a quebra de linha já normalizada. */
export function readDiffBefore(lines: readonly DiffLine[]): string {
  return lines
    .filter((line) => line.type !== "added")
    .map((line) => line.content)
    .join("\n");
}

/** Texto atual com um único trecho trocado pelo da versão comparada. */
export function applyDiffHunk(lines: readonly DiffLine[], hunkStart: number): string {
  let hunkEnd = hunkStart;
  while (hunkEnd < lines.length && lines[hunkEnd]!.type !== "unchanged") hunkEnd += 1;
  return lines
    .filter((line, index) => {
      const inHunk = index >= hunkStart && index < hunkEnd;
      return line.type !== (inHunk ? "removed" : "added");
    })
    .map((line) => line.content)
    .join("\n");
}

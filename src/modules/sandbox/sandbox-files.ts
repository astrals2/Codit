import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type {
  SandboxLanguage,
  SandboxProjectFilesJson,
} from "@/lib/supabase/database.types";
import { LANGUAGE_CATALOG } from "@/modules/sandbox/language-catalog";
import {
  ALLOWED_PROJECT_FILE_EXTENSIONS,
  getAllowedFileExtension,
  SANDBOX_FILE_LIMITS,
  validateProjectFilePath,
  validateProjectFilesMap,
} from "@/modules/sandbox/sandbox-files-config";

export {
  ALLOWED_PROJECT_FILE_EXTENSIONS,
  SANDBOX_FILE_LIMITS,
  validateProjectFilePath,
  validateProjectFilesMap,
};

export type SandboxFileKey = string;

/** Mapa dinâmico de arquivos do projeto: caminho relativo -> conteúdo. */
export type SandboxProjectFiles = Record<string, string>;

export const SANDBOX_FILE_TABS: ReadonlyArray<{
  key: "index.html" | "styles.css" | "script.js";
  label: string;
  editorLanguage: "html" | "css" | "javascript";
}> = [
  { key: "index.html", label: "index.html", editorLanguage: "html" },
  { key: "styles.css", label: "styles.css", editorLanguage: "css" },
  { key: "script.js", label: "script.js", editorLanguage: "javascript" },
] as const;

export const MAX_SANDBOX_FILES_TOTAL_LENGTH =
  SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS;
export const MAX_SANDBOX_SINGLE_FILE_LENGTH =
  SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE;
export const SUPPORTED_IMPORT_EXTENSIONS = ALLOWED_PROJECT_FILE_EXTENSIONS;
export const MAX_IMPORT_FILES = SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT;
export const MAX_IMPORT_FILE_BYTES = SANDBOX_FILE_LIMITS.MAX_IMPORT_FILE_BYTES;
export const MAX_IMPORT_TOTAL_BYTES = SANDBOX_FILE_LIMITS.MAX_IMPORT_TOTAL_BYTES;

export function isMultiFileWebLanguage(language: SandboxLanguage): boolean {
  return (
    language === "html_css_js" ||
    language === "html" ||
    language === "css" ||
    language === "javascript"
  );
}

export function getDefaultActiveTab(language: SandboxLanguage): string {
  if (language === "css") {
    return "styles.css";
  }
  if (language === "javascript") {
    return "script.js";
  }
  if (language === "html_css_js" || language === "html") {
    return "index.html";
  }
  return LANGUAGE_CATALOG[language].fileName;
}

export function resolveEntryFile(
  language: SandboxLanguage,
  files: SandboxProjectFiles,
  explicitEntry?: string | null,
): string {
  if (explicitEntry && Object.prototype.hasOwnProperty.call(files, explicitEntry)) {
    return explicitEntry;
  }
  const preferred = getDefaultActiveTab(language);
  if (Object.prototype.hasOwnProperty.call(files, preferred)) {
    return preferred;
  }
  const keys = Object.keys(files);
  return keys[0] ?? preferred;
}

function dedentBlock(block: string): string {
  const lines = block.replace(/^\r?\n/, "").replace(/\r?\n\s*$/, "").split(/\r?\n/);
  const nonEmpty = lines.filter((line) => line.trim().length > 0);
  if (nonEmpty.length === 0) {
    return "";
  }
  const minIndent = Math.min(
    ...nonEmpty.map((line) => {
      const match = line.match(/^(\s*)/);
      return match?.[1]?.length ?? 0;
    }),
  );
  return lines.map((line) => line.slice(minIndent)).join("\n").trim();
}

export function normalizeSandboxFiles(
  raw: SandboxProjectFilesJson | null | undefined,
): SandboxProjectFiles | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const candidate = raw as Record<string, unknown>;
  const normalized: SandboxProjectFiles = {};
  let count = 0;

  for (const [key, value] of Object.entries(candidate)) {
    if (typeof value !== "string") {
      continue;
    }
    const check = validateProjectFilePath(key);
    if (!check.valid) {
      continue;
    }
    normalized[check.normalized] = value;
    count += 1;
  }

  if (count === 0) {
    return null;
  }

  return normalized;
}

export function extractFilesFromLegacySource(
  language: SandboxLanguage,
  sourceCode: string,
): SandboxProjectFiles {
  const raw = sourceCode ?? "";

  if (!isMultiFileWebLanguage(language)) {
    const fileName = LANGUAGE_CATALOG[language].fileName;
    return { [fileName]: raw };
  }

  if (language === "css") {
    return {
      "index.html": "",
      "styles.css": raw,
      "script.js": "",
    };
  }

  if (language === "javascript") {
    return {
      "index.html": "",
      "styles.css": "",
      "script.js": raw,
    };
  }

  const styleMatches: string[] = [];
  let remaining = raw.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
    (_full, content: string) => {
      const cleaned = dedentBlock(content);
      if (cleaned) {
        styleMatches.push(cleaned);
      }
      return "";
    },
  );

  const scriptMatches: string[] = [];
  remaining = remaining.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (full, attrs: string, content: string) => {
      if (/\bsrc\s*=/i.test(attrs)) {
        return full;
      }
      const cleaned = dedentBlock(content);
      if (cleaned) {
        scriptMatches.push(cleaned);
      }
      return "";
    },
  );

  const bodyMatch = remaining.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const htmlContent =
    bodyMatch?.[1] !== undefined
      ? dedentBlock(bodyMatch[1])
      : dedentBlock(remaining);

  return {
    "index.html": htmlContent,
    "styles.css": styleMatches.join("\n\n"),
    "script.js": scriptMatches.join("\n\n"),
  };
}

export function resolveProjectFiles(
  language: SandboxLanguage,
  sourceCode: string,
  persistedFiles?: SandboxProjectFilesJson | null,
): SandboxProjectFiles {
  const normalized = normalizeSandboxFiles(persistedFiles);
  if (normalized) {
    return normalized;
  }
  return extractFilesFromLegacySource(language, sourceCode);
}

export function getStarterFilesForLanguage(
  language: SandboxLanguage,
): SandboxProjectFiles {
  return extractFilesFromLegacySource(
    language,
    LANGUAGE_CATALOG[language].starterCode,
  );
}

function escapeStyleClose(css: string): string {
  return css.replace(/<\/(style)/gi, "\\3c/$1");
}

function escapeScriptClose(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1");
}

export function resolveRelativePath(baseFile: string, relativeRef: string): string | null {
  const cleanRef = relativeRef.split("?")[0]?.split("#")[0]?.trim() ?? "";
  if (!cleanRef || /^(?:https?:|data:|blob:|\/\/)/i.test(cleanRef)) {
    return null;
  }
  const baseParts = baseFile.split("/").slice(0, -1);
  const refParts = cleanRef.replace(/^\.\//, "").split("/");
  const combined = [...baseParts];

  for (const part of refParts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (combined.length === 0) return null;
      combined.pop();
    } else {
      combined.push(part);
    }
  }
  return combined.join("/");
}

/**
 * Compila o conjunto de arquivos para o código principal executável.
 * Em projetos Web, resolve `<link rel="stylesheet" href="...">` e `<script src="...">`
 * relativos usando o mapa virtual de arquivos, mantendo compatibilidade total com
 * `index.html` + `styles.css` + `script.js`.
 */
export function compileProjectFilesToSource(
  language: SandboxLanguage,
  files: SandboxProjectFiles,
  entryFile?: string | null,
): string {
  const resolvedEntry = resolveEntryFile(language, files, entryFile);

  if (!isMultiFileWebLanguage(language)) {
    return files[resolvedEntry] ?? "";
  }

  const htmlKey = resolvedEntry.toLowerCase().endsWith(".html")
    ? resolvedEntry
    : Object.prototype.hasOwnProperty.call(files, "index.html")
      ? "index.html"
      : resolvedEntry;

  // Sem página no projeto, o arquivo principal é código, não HTML.
  const entryIsJs = /\.(?:js|mjs|cjs)$/i.test(htmlKey);
  const entryIsCss = /\.css$/i.test(htmlKey);
  const htmlRaw = entryIsJs || entryIsCss ? "" : (files[htmlKey] ?? "");
  const cssKey = entryIsCss && !files["styles.css"]?.trim() ? htmlKey : "styles.css";
  const jsKey = entryIsJs && !files["script.js"]?.trim() ? htmlKey : "script.js";
  const defaultCss = files[cssKey] ?? "";
  const defaultJs = files[jsKey] ?? "";

  if (language === "javascript" && !htmlRaw.trim() && !defaultCss.trim()) {
    return files[resolvedEntry] ?? defaultJs;
  }

  if (language === "css" && !htmlRaw.trim() && !defaultJs.trim()) {
    return files[resolvedEntry] ?? defaultCss;
  }

  const inlinedFiles = new Set<string>();

  // Resolve <link rel="stylesheet" href="..."> relativos
  let html = htmlRaw.replace(
    /<link\b([^>]*?)\bhref=["']([^"']+)["']([^>]*)\/?>/gi,
    (full, before: string, href: string, after: string) => {
      const attrs = `${before} ${after}`;
      if (!/\brel=["']stylesheet["']/i.test(attrs)) {
        return full;
      }
      const target = resolveRelativePath(htmlKey, href);
      if (target && Object.prototype.hasOwnProperty.call(files, target)) {
        inlinedFiles.add(target);
        return `<style data-codit-file="${target}">\n${escapeStyleClose(files[target] ?? "")}\n</style>`;
      }
      return full;
    },
  );

  // Resolve <script src="..."> relativos
  html = html.replace(
    /<script\b([^>]*?)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (full, _before: string, src: string) => {
      const target = resolveRelativePath(htmlKey, src);
      if (target && Object.prototype.hasOwnProperty.call(files, target)) {
        inlinedFiles.add(target);
        return `<script data-codit-file="${target}">\n${escapeScriptClose(files[target] ?? "")}\n</script>`;
      }
      return full;
    },
  );

  const shouldInjectDefaultCss =
    defaultCss.trim().length > 0 && !inlinedFiles.has(cssKey);
  const shouldInjectDefaultJs =
    defaultJs.trim().length > 0 && !inlinedFiles.has(jsKey);

  const styleBlock = shouldInjectDefaultCss
    ? `    <style>\n${escapeStyleClose(defaultCss)}\n    </style>`
    : "";
  const scriptBlock = shouldInjectDefaultJs
    ? `    <script data-codit-file="${jsKey}">\n${escapeScriptClose(defaultJs)}\n    </script>`
    : "";

  if (/<html[\s>]/i.test(html) || /<!doctype\s+html/i.test(html)) {
    let compiled = html;
    if (styleBlock) {
      if (/<\/head>/i.test(compiled)) {
        compiled = compiled.replace(/<\/head>/i, () => `${styleBlock}\n</head>`);
      } else if (/<head[^>]*>/i.test(compiled)) {
        compiled = compiled.replace(
          /<head[^>]*>/i,
          (match) => `${match}\n${styleBlock}`,
        );
      } else {
        compiled = `${styleBlock}\n${compiled}`;
      }
    }
    if (scriptBlock) {
      if (/<\/body>/i.test(compiled)) {
        compiled = compiled.replace(/<\/body>/i, () => `${scriptBlock}\n</body>`);
      } else {
        compiled = `${compiled}\n${scriptBlock}`;
      }
    }
    return compiled;
  }

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
${styleBlock ? `${styleBlock}\n` : ""}  </head>
  <body>
${html}
${scriptBlock ? `${scriptBlock}\n` : ""}  </body>
</html>`;
}

export function getTotalFilesLength(files: SandboxProjectFiles): number {
  let total = 0;
  for (const content of Object.values(files)) {
    total += content.length;
  }
  return total;
}

export class SandboxFileImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxFileImportError";
  }
}

export interface SkippedImportFile {
  name: string;
  reason: string;
}

export interface ImportedSandboxProject {
  language: SandboxLanguage;
  sourceCode: string;
  files: SandboxProjectFiles;
  entryFile: string;
  importedFileNames: string[];
  skippedFiles: SkippedImportFile[];
}

export function buildProjectZipFileName(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "projeto-codit"}.zip`;
}

export function exportProjectToZipBytes(input: {
  language: SandboxLanguage;
  sourceCode: string;
  files?: SandboxProjectFiles | null;
}): Uint8Array {
  const archiveEntries: Record<string, Uint8Array> = {};
  const resolved =
    input.files && Object.keys(input.files).length > 0
      ? input.files
      : resolveProjectFiles(input.language, input.sourceCode, null);

  for (const [filePath, content] of Object.entries(resolved)) {
    const check = validateProjectFilePath(filePath);
    if (check.valid) {
      archiveEntries[check.normalized] = strToU8(content);
    }
  }

  return zipSync(archiveEntries, { level: 6 });
}

function getBaseFileName(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, "/");
  const segments = normalized.split("/");
  return segments[segments.length - 1] ?? "";
}

function stripCommonRootFolder(paths: string[]): Map<string, string> {
  const map = new Map<string, string>();
  if (paths.length === 0) {
    return map;
  }
  const splitAll = paths.map((p) => p.split("/"));
  const firstRoot = splitAll[0]![0];
  const allShareRoot =
    Boolean(firstRoot) &&
    splitAll.every((parts) => parts.length > 1 && parts[0] === firstRoot);

  for (const p of paths) {
    map.set(p, allShareRoot ? p.slice(firstRoot!.length + 1) : p);
  }
  return map;
}

function inferLanguageFromFiles(
  filePaths: string[],
  fallback?: SandboxLanguage,
): SandboxLanguage {
  const lowerPaths = filePaths.map((p) => p.toLowerCase());
  const hasHtml = lowerPaths.some((p) => p.endsWith(".html"));
  const hasCss = lowerPaths.some((p) => p.endsWith(".css"));
  const hasJs = lowerPaths.some((p) => p.endsWith(".js"));
  const hasPy = lowerPaths.some((p) => p.endsWith(".py"));
  const hasTs = lowerPaths.some((p) => p.endsWith(".ts"));
  const hasJsx = lowerPaths.some((p) => p.endsWith(".jsx") || p.endsWith(".tsx"));
  const hasSql = lowerPaths.some((p) => p.endsWith(".sql"));

  if (fallback && isMultiFileWebLanguage(fallback) && (hasHtml || hasCss || hasJs)) {
    return fallback;
  }
  if (hasHtml) return "html_css_js";
  if (hasPy) return "python";
  if (hasJsx) return "react";
  if (hasTs) return "typescript";
  if (hasSql) return "sql";
  if (hasJs) return "javascript";
  if (hasCss) return "css";
  return fallback ?? "html_css_js";
}

export function importProjectFromEntries(
  entries: ReadonlyArray<{ name: string; content: string }>,
  options?: {
    currentLanguage?: SandboxLanguage;
    currentFiles?: SandboxProjectFiles | null;
    replaceAllFiles?: boolean;
    /** @deprecated Use replaceAllFiles */
    replaceAllWebFiles?: boolean;
  },
): ImportedSandboxProject {
  if (entries.length === 0) {
    throw new SandboxFileImportError(
      "Nenhum arquivo suportado encontrado para importar.",
    );
  }

  const replaceAll = Boolean(
    options?.replaceAllFiles ?? options?.replaceAllWebFiles,
  );

  const nextFiles: SandboxProjectFiles =
    !replaceAll && options?.currentFiles ? { ...options.currentFiles } : {};
  let totalChars = getTotalFilesLength(nextFiles);
  const importedNames: string[] = [];
  const skippedFiles: SkippedImportFile[] = [];

  for (const entry of entries) {
    const cleanPath = entry.name.replace(/\\/g, "/").replace(/^\/+/, "");
    const pathCheck = validateProjectFilePath(cleanPath);
    if (!pathCheck.valid) {
      skippedFiles.push({
        name: entry.name,
        reason: pathCheck.error ?? "Caminho ou extensão não permitidos.",
      });
      continue;
    }

    const normalizedPath = pathCheck.normalized;
    const isReplacingExisting = Object.prototype.hasOwnProperty.call(
      nextFiles,
      normalizedPath,
    );

    if (
      !isReplacingExisting &&
      Object.keys(nextFiles).length >= SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT
    ) {
      skippedFiles.push({
        name: normalizedPath,
        reason: `Limite de ${SANDBOX_FILE_LIMITS.MAX_FILES_PER_PROJECT} arquivos por projeto atingido.`,
      });
      continue;
    }

    if (entry.content.length > SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE) {
      skippedFiles.push({
        name: normalizedPath,
        reason: `Excede o limite de ${SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE.toLocaleString("pt-BR")} caracteres por arquivo.`,
      });
      continue;
    }

    const previousLen = isReplacingExisting
      ? (nextFiles[normalizedPath]?.length ?? 0)
      : 0;
    const projectedTotal = totalChars - previousLen + entry.content.length;
    if (projectedTotal > SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS) {
      skippedFiles.push({
        name: normalizedPath,
        reason: `Excede o limite total de ${SANDBOX_FILE_LIMITS.MAX_TOTAL_PROJECT_CHARS.toLocaleString("pt-BR")} caracteres no projeto.`,
      });
      continue;
    }

    nextFiles[normalizedPath] = entry.content;
    totalChars = projectedTotal;
    importedNames.push(normalizedPath);
  }

  if (importedNames.length === 0) {
    const firstReason =
      skippedFiles[0]?.reason ?? "Nenhum arquivo válido para importar.";
    throw new SandboxFileImportError(firstReason);
  }

  const nextLanguage = inferLanguageFromFiles(
    Object.keys(nextFiles),
    options?.currentLanguage,
  );
  const entryFile = resolveEntryFile(nextLanguage, nextFiles, null);
  const compiledSource = compileProjectFilesToSource(
    nextLanguage,
    nextFiles,
    entryFile,
  );

  return {
    language: nextLanguage,
    sourceCode: compiledSource.slice(0, SANDBOX_FILE_LIMITS.MAX_CHARS_PER_FILE),
    files: nextFiles,
    entryFile,
    importedFileNames: importedNames,
    skippedFiles,
  };
}

export function importProjectFromZipBytes(
  zipBytes: Uint8Array,
  options?: {
    currentLanguage?: SandboxLanguage;
    currentFiles?: SandboxProjectFiles | null;
  },
): ImportedSandboxProject {
  if (zipBytes.byteLength > MAX_IMPORT_TOTAL_BYTES) {
    throw new SandboxFileImportError(
      "O arquivo .zip excede o limite máximo de 2 MB.",
    );
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    unzipped = unzipSync(zipBytes);
  } catch {
    throw new SandboxFileImportError(
      "Não foi possível abrir o arquivo .zip. Verifique se o pacote está íntegro.",
    );
  }

  const candidatePaths = Object.keys(unzipped).filter((rawPath) => {
    if (
      rawPath.endsWith("/") ||
      rawPath.startsWith("__MACOSX/") ||
      getBaseFileName(rawPath).startsWith(".")
    ) {
      return false;
    }
    return true;
  });

  const strippedMap = stripCommonRootFolder(candidatePaths);
  const entries: Array<{ name: string; content: string }> = [];
  const preSkipped: SkippedImportFile[] = [];
  let totalBytes = 0;

  for (const rawPath of candidatePaths) {
    const bytes = unzipped[rawPath]!;
    const relativePath = strippedMap.get(rawPath) ?? rawPath;
    const baseName = getBaseFileName(relativePath);

    if (!getAllowedFileExtension(baseName)) {
      preSkipped.push({
        name: relativePath,
        reason: "Extensão não suportada.",
      });
      continue;
    }

    if (bytes.byteLength > MAX_IMPORT_FILE_BYTES) {
      preSkipped.push({
        name: relativePath,
        reason: "Arquivo excede o limite máximo de 256 KB.",
      });
      continue;
    }

    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_IMPORT_TOTAL_BYTES) {
      preSkipped.push({
        name: relativePath,
        reason: "Tamanho total descompactado excede 2 MB.",
      });
      continue;
    }

    entries.push({
      name: relativePath,
      content: strFromU8(bytes),
    });
  }

  if (entries.length === 0) {
    const reason =
      preSkipped[0]?.reason ??
      "Nenhum arquivo suportado encontrado dentro do .zip.";
    throw new SandboxFileImportError(reason);
  }

  const result = importProjectFromEntries(entries, {
    ...options,
    replaceAllFiles: true,
  });

  return {
    ...result,
    skippedFiles: [...preSkipped, ...result.skippedFiles],
  };
}

export async function importProjectFromLocalFiles(
  fileList: ReadonlyArray<File>,
  options?: {
    currentLanguage?: SandboxLanguage;
    currentFiles?: SandboxProjectFiles | null;
  },
): Promise<ImportedSandboxProject> {
  if (fileList.length === 0) {
    throw new SandboxFileImportError(
      "Selecione ao menos um arquivo para importar.",
    );
  }

  const zipFiles = fileList.filter((file) =>
    file.name.toLowerCase().endsWith(".zip"),
  );

  if (zipFiles.length > 0) {
    if (fileList.length > 1) {
      throw new SandboxFileImportError(
        "Importe apenas um arquivo .zip por vez.",
      );
    }
    const zipFile = zipFiles[0]!;
    if (zipFile.size > MAX_IMPORT_TOTAL_BYTES) {
      throw new SandboxFileImportError(
        "O arquivo .zip excede o limite máximo de 2 MB.",
      );
    }
    const buffer = await zipFile.arrayBuffer();
    return importProjectFromZipBytes(new Uint8Array(buffer), options);
  }

  let totalBytes = 0;
  const entries: Array<{ name: string; content: string }> = [];
  const preSkipped: SkippedImportFile[] = [];

  for (const file of fileList) {
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      preSkipped.push({
        name: file.name,
        reason: "Excede o limite máximo de 256 KB.",
      });
      continue;
    }
    totalBytes += file.size;
    if (totalBytes > MAX_IMPORT_TOTAL_BYTES) {
      preSkipped.push({
        name: file.name,
        reason: "Tamanho total dos arquivos excede 2 MB.",
      });
      continue;
    }
    entries.push({
      name: file.name,
      content: await file.text(),
    });
  }

  if (entries.length === 0) {
    throw new SandboxFileImportError(
      preSkipped[0]?.reason ?? "Nenhum arquivo válido para importar.",
    );
  }

  const result = importProjectFromEntries(entries, options);
  return {
    ...result,
    skippedFiles: [...preSkipped, ...result.skippedFiles],
  };
}

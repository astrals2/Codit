"use client";

import { useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import {
  replaceInProjectFiles,
  searchProjectFiles,
} from "@/modules/sandbox/sandbox-search";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface ProjectSearchModalProps {
  open: boolean;
  files: SandboxProjectFiles;
  /** false durante colaboração em tempo real (substituição em massa não sincroniza com o Yjs). */
  canReplace: boolean;
  onOpenFile: (filePath: string) => void;
  onReplaceAll: (nextFiles: SandboxProjectFiles, replacements: number) => void;
  onClose: () => void;
}

const optionButtonClass = (active: boolean) =>
  `min-h-8 rounded-md border px-2 font-mono text-[11px] transition-colors ${
    active
      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]"
      : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
  }`;

export function ProjectSearchModal({
  open,
  files,
  canReplace,
  onOpenFile,
  onReplaceAll,
  onClose,
}: ProjectSearchModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useDialogA11y({ open, containerRef, initialFocusRef: inputRef, onClose });

  const result = useMemo(
    () => searchProjectFiles(files, query, { caseSensitive, useRegex }),
    [files, query, caseSensitive, useRegex],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, typeof result.matches>();
    for (const match of result.matches) {
      const list = map.get(match.path) ?? [];
      list.push(match);
      map.set(match.path, list);
    }
    return [...map.entries()];
  }, [result]);

  if (!open) {
    return null;
  }

  function handleReplaceAll() {
    const replaced = replaceInProjectFiles(files, query, replacement, {
      caseSensitive,
      useRegex,
    });
    if (replaced.replacements > 0) {
      onReplaceAll(replaced.files, replaced.replacements);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("projectSearch.findAndReplaceInTheProject")}
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/55 px-4 pt-16"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <div className="space-y-2 border-b border-[var(--border-subtle)] p-2">
          <div className="flex items-center gap-1.5">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("projectSearch.findInEveryFile")}
              aria-label={t("projectSearch.textToFindInTheProject")}
              className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              aria-pressed={caseSensitive}
              title={t("projectSearch.matchCase")}
              onClick={() => setCaseSensitive((value) => !value)}
              className={optionButtonClass(caseSensitive)}
            >
              Aa
            </button>
            <button
              type="button"
              aria-pressed={useRegex}
              title={t("projectSearch.useRegularExpression")}
              onClick={() => setUseRegex((value) => !value)}
              className={optionButtonClass(useRegex)}
            >
              .*
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              placeholder={t("projectSearch.replaceWith")}
              aria-label={t("projectSearch.replacementText")}
              className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
            <button
              type="button"
              disabled={!canReplace || result.matches.length === 0}
              title={
                canReplace
                  ? undefined
                  : t("projectSearch.unavailableDuringLiveCollaboration")
              }
              onClick={handleReplaceAll}
              className="min-h-9 rounded-md bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-primary-fg)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("projectSearch.replaceAll")}
            </button>
          </div>
          <p
            role="status"
            aria-live="polite"
            className={`font-mono text-[11px] ${
              result.error
                ? "text-[var(--status-error)]"
                : "text-[var(--text-muted)]"
            }`}
          >
            {result.error
              ? result.error
              : query
                ? t("projectSearch.results", {
                    count: `${result.matches.length}${result.truncated ? "+" : ""}`,
                    files: grouped.length,
                  })
                : t("projectSearch.typeToSearch")}
          </p>
        </div>

        <ul
          aria-label={t("projectSearch.searchResults")}
          className="max-h-72 overflow-y-auto p-1"
        >
          {grouped.map(([path, matches]) => (
            <li key={path} className="mb-1">
              <button
                type="button"
                onClick={() => {
                  onOpenFile(path);
                  onClose();
                }}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
              >
                <span className="truncate">{path}</span>
                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                  {matches.length}
                </span>
              </button>
              <ul>
                {matches.slice(0, 20).map((match) => (
                  <li
                    key={`${match.line}:${match.column}`}
                    className="truncate px-4 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                  >
                    <span className="mr-2 text-[var(--text-muted)]">
                      {match.line}
                    </span>
                    {match.lineText.trim().slice(0, 140)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

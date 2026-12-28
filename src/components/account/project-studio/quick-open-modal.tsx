"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface QuickOpenModalProps {
  open: boolean;
  filePaths: readonly string[];
  entryFile: string;
  activeFile: string;
  onSelectFile: (filePath: string) => void;
  onClose: () => void;
}

export function QuickOpenModal({
  open,
  filePaths,
  entryFile,
  activeFile,
  onSelectFile,
  onClose,
}: QuickOpenModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useDialogA11y({
    open,
    containerRef,
    initialFocusRef: inputRef,
    onClose,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...filePaths].sort((a, b) => a.localeCompare(b));
    if (!q) return sorted;
    return sorted.filter((path) => path.toLowerCase().includes(q));
  }, [filePaths, query]);

  const activeIndex =
    filtered.length === 0 ? 0 : Math.min(selectedIndex, filtered.length - 1);

  if (!open) {
    return null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        filtered.length === 0 ? 0 : (idx + 1) % filtered.length,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((idx) =>
        filtered.length === 0
          ? 0
          : (idx - 1 + filtered.length) % filtered.length,
      );
    } else if (event.key === "Enter" && filtered[activeIndex]) {
      event.preventDefault();
      onSelectFile(filtered[activeIndex]!);
      setQuery("");
      setSelectedIndex(0);
      onClose();
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("quickOpen.openFileQuickly")}
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/55 px-4 pt-16"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={containerRef}
        className="w-full max-w-md overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <div className="border-b border-[var(--border-subtle)] p-2">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={t("studio.quickOpen.placeholder")}
            aria-label={t("quickOpen.searchProjectFile")}
            className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </div>
        <ul
          role="listbox"
          aria-label={t("quickOpen.fileResults")}
          className="max-h-64 overflow-y-auto p-1"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-4 text-center font-mono text-xs text-[var(--text-muted)]">
              {t("studio.quickOpen.empty")}
            </li>
          ) : (
            filtered.map((path, index) => {
              const isSelected = index === activeIndex;
              const isEntry = path === entryFile;
              const isActive = path === activeFile;
              return (
                <li key={path} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => {
                      onSelectFile(path);
                      setQuery("");
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                      isSelected
                        ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                    }`}
                  >
                    <span className="truncate">{path}</span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11px]">
                      {isEntry ? (
                        <span className="rounded bg-[var(--accent-primary)]/15 px-1.5 py-0.5 text-[var(--accent-primary)]">
                          principal
                        </span>
                      ) : null}
                      {isActive ? (
                        <span className="text-[var(--text-muted)]">aberto</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}

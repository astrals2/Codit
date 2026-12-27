"use client";

import type { MouseEvent } from "react";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface MobileCodeShortcutItem {
  id: string;
  label: string;
  ariaLabelKey: TranslationKey;
  action:
    | { type: "insert"; text: string; cursorOffset?: number }
    | { type: "move"; direction: "left" | "right" };
}

export const MOBILE_CODE_SHORTCUTS: readonly MobileCodeShortcutItem[] = [
  { id: "tab", label: "Tab", ariaLabelKey: "mobileCodeToolbar.insertTabIndentation", action: { type: "insert", text: "  " } },
  { id: "parens", label: "( )", ariaLabelKey: "mobileCodeToolbar.insertParentheses", action: { type: "insert", text: "()", cursorOffset: -1 } },
  { id: "brackets", label: "[ ]", ariaLabelKey: "mobileCodeToolbar.insertBrackets", action: { type: "insert", text: "[]", cursorOffset: -1 } },
  { id: "braces", label: "{ }", ariaLabelKey: "mobileCodeToolbar.insertBraces", action: { type: "insert", text: "{}", cursorOffset: -1 } },
  { id: "dquote", label: '"', ariaLabelKey: "mobileCodeToolbar.insertDoubleQuotes", action: { type: "insert", text: '""', cursorOffset: -1 } },
  { id: "squote", label: "'", ariaLabelKey: "mobileCodeToolbar.insertSingleQuotes", action: { type: "insert", text: "''", cursorOffset: -1 } },
  { id: "colon", label: ":", ariaLabelKey: "mobileCodeToolbar.insertColon", action: { type: "insert", text: ":" } },
  { id: "semi", label: ";", ariaLabelKey: "mobileCodeToolbar.insertSemicolon", action: { type: "insert", text: ";" } },
  { id: "eq", label: "=", ariaLabelKey: "mobileCodeToolbar.insertEquals", action: { type: "insert", text: "=" } },
  { id: "plus", label: "+", ariaLabelKey: "mobileCodeToolbar.insertPlusSign", action: { type: "insert", text: "+" } },
  { id: "minus", label: "-", ariaLabelKey: "mobileCodeToolbar.insertMinus", action: { type: "insert", text: "-" } },
  { id: "star", label: "*", ariaLabelKey: "mobileCodeToolbar.insertAsterisk", action: { type: "insert", text: "*" } },
  { id: "hash", label: "#", ariaLabelKey: "mobileCodeToolbar.insertHash", action: { type: "insert", text: "#" } },
  { id: "under", label: "_", ariaLabelKey: "mobileCodeToolbar.insertUnderscore", action: { type: "insert", text: "_" } },
  { id: "left", label: "←", ariaLabelKey: "mobileCodeToolbar.moveCursorLeft", action: { type: "move", direction: "left" } },
  { id: "right", label: "→", ariaLabelKey: "mobileCodeToolbar.moveCursorRight", action: { type: "move", direction: "right" } },
];

interface MobileCodeToolbarProps {
  tabString: string;
  onInsertText: (text: string, cursorOffset?: number) => void;
  onMoveCursor: (direction: "left" | "right") => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onRun?: () => void;
  /** Troca de arquivo por botão (alternativa ao gesto de deslizar). */
  onPreviousFile?: (() => void) | null;
  onNextFile?: (() => void) | null;
}

const ACTION_BUTTON_CLASS =
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] active:bg-[var(--accent-soft)] disabled:opacity-40";

export function MobileCodeToolbar({
  tabString,
  onInsertText,
  onMoveCursor,
  onUndo,
  onRedo,
  onRun,
  onPreviousFile,
  onNextFile,
}: MobileCodeToolbarProps) {
  const { t } = useI18n();
  function handleMouseDown(event: MouseEvent<HTMLButtonElement>) {
    // Mantém o foco no editor para não fechar o teclado virtual no celular.
    event.preventDefault();
  }

  const actions: Array<{
    id: string;
    label: string;
    onClick: (() => void) | null | undefined;
    primary?: boolean;
  }> = [
    { id: "undo", label: t("studioPlus.toolbar.undo"), onClick: onUndo },
    { id: "redo", label: t("studioPlus.toolbar.redo"), onClick: onRedo },
    { id: "prev", label: t("studioPlus.toolbar.prevFile"), onClick: onPreviousFile },
    { id: "next", label: t("studioPlus.toolbar.nextFile"), onClick: onNextFile },
  ];

  return (
    <div
      role="toolbar"
      aria-label={t("studioPlus.toolbar.label")}
      className="codit-no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 lg:hidden"
    >
      {onRun ? (
        <button
          type="button"
          onMouseDown={handleMouseDown}
          onClick={onRun}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 text-xs font-semibold text-[var(--accent-primary-fg)]"
        >
          {t("studioPlus.toolbar.run")}
        </button>
      ) : null}
      {actions.map((action) =>
        action.onClick === undefined ? null : (
          <button
            key={action.id}
            type="button"
            disabled={action.onClick === null}
            onMouseDown={handleMouseDown}
            onClick={() => action.onClick?.()}
            className={ACTION_BUTTON_CLASS}
          >
            {action.label}
          </button>
        ),
      )}
      <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-[var(--border-subtle)]" />
      {MOBILE_CODE_SHORTCUTS.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-label={t(item.ariaLabelKey)}
          onMouseDown={handleMouseDown}
          onClick={() => {
            if (item.action.type === "move") {
              onMoveCursor(item.action.direction);
            } else {
              const text = item.id === "tab" ? tabString : item.action.text;
              onInsertText(text, item.action.cursorOffset);
            }
          }}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs font-medium text-[var(--text-primary)] active:bg-[var(--accent-soft)] active:text-[var(--accent-primary)]"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

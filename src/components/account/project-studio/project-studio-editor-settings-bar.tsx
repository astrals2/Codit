"use client";

import {
  DEFAULT_EDITOR_PREFS,
  EDITOR_FONT_SIZES,
  EDITOR_TAB_SIZES,
} from "@/modules/theme/appearance-catalog";
import { useI18n } from "@/modules/i18n/i18n-provider";

type EditorPreferences = typeof DEFAULT_EDITOR_PREFS;

interface ProjectStudioEditorSettingsBarProps {
  editorPrefs: EditorPreferences;
  onUpdateEditorPrefs: (patch: Partial<EditorPreferences>) => void;
  onClose: () => void;
}

export function ProjectStudioEditorSettingsBar({
  editorPrefs,
  onUpdateEditorPrefs,
  onClose,
}: ProjectStudioEditorSettingsBarProps) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t("projectStudioEditorSettingsBar.codeEditorSettings")}
      className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            {t("projectStudioEditorSettingsBar.font")}
          </span>
          <div
            role="radiogroup"
            aria-label={t("appearance.fontSize")}
            className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {EDITOR_FONT_SIZES.map((size) => {
              const active = editorPrefs.fontSize === size;
              return (
                <button
                  key={size}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateEditorPrefs({ fontSize: size })}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                    active
                      ? "bg-[var(--accent-primary)] font-semibold text-[var(--accent-primary-fg)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {size}px
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            Tab:
          </span>
          <div
            role="radiogroup"
            aria-label={t("appearance.tabSize2")}
            className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {EDITOR_TAB_SIZES.map((tabSize) => {
              const active = editorPrefs.tabSize === tabSize;
              return (
                <button
                  key={tabSize}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateEditorPrefs({ tabSize })}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] transition-colors ${
                    active
                      ? "bg-[var(--accent-primary)] font-semibold text-[var(--accent-primary-fg)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tabSize}
                </button>
              );
            })}
          </div>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={editorPrefs.lineWrapping}
            onChange={(event) =>
              onUpdateEditorPrefs({ lineWrapping: event.target.checked })
            }
            className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
          />
          <span>{t("appearance.wordWrap")}</span>
        </label>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={editorPrefs.lineNumbers}
            onChange={(event) =>
              onUpdateEditorPrefs({ lineNumbers: event.target.checked })
            }
            className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-primary)]"
          />
          <span>{t("appearance.lineNumbers")}</span>
        </label>
      </div>

      <button
        type="button"
        onClick={onClose}
        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        {t("auth.hidePassword")}
      </button>
    </aside>
  );
}

"use client";

import { useState } from "react";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { ACCENT_PRESETS, normalizeAccentHex } from "@/modules/theme/accent";
import { useAppearance } from "@/modules/theme/appearance-provider";

export function AccentPicker() {
  const { t } = useI18n();
  const { prefs, updateAppearance } = useAppearance();
  const current = prefs.accentHex ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? current;
  const invalid = draft !== null && draft !== "" && !normalizeAccentHex(draft);

  const apply = (hex: string | null) => {
    setDraft(null);
    updateAppearance({ accentHex: hex });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          {t("appearance.accent.title")}
        </span>
        {current ? (
          <button
            type="button"
            onClick={() => apply(null)}
            className="text-[11px] text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)]"
          >
            {t("appearance.accent.useTheme")}
          </button>
        ) : null}
      </div>
      <div
        role="group"
        aria-label={t("appearance.accent.presets")}
        className="flex flex-wrap gap-2"
      >
        {ACCENT_PRESETS.map((preset) => (
          <button
            key={preset.hex}
            type="button"
            aria-label={preset.label}
            title={preset.label}
            aria-pressed={current === preset.hex}
            onClick={() => apply(preset.hex)}
            className="h-8 w-8 rounded-full border border-[var(--border-strong)] aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-[var(--text-primary)]"
            style={{ backgroundColor: preset.hex }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={t("appearance.accent.custom")}
          value={(current || "#D97706").toLowerCase()}
          onChange={(event) => apply(event.target.value)}
          className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
        />
        <input
          aria-label={t("appearance.accent.hexAria")}
          aria-invalid={invalid}
          value={text}
          placeholder="#5865F2"
          maxLength={7}
          spellCheck={false}
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            // Só aplica a forma completa, para não trocar de cor no meio da digitação.
            if (/^#?[0-9a-f]{6}$/i.test(value.trim())) {
              updateAppearance({ accentHex: value });
            }
          }}
          onBlur={() => {
            const hex = draft === null ? null : normalizeAccentHex(draft);
            if (hex) apply(hex);
            else setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            const hex = normalizeAccentHex(text);
            if (hex) apply(hex);
          }}
          className="h-9 w-28 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 font-mono text-xs text-[var(--text-primary)] aria-invalid:border-[var(--status-error)]"
        />
        {invalid ? (
          <span
            role="status"
            className="text-[11px] text-[var(--status-error)]"
          >
            {t("accentPicker.use6DigitsLike5865f2")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

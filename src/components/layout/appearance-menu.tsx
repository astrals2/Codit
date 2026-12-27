"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AccentPicker } from "@/components/layout/accent-picker";
import { ToggleRow } from "@/components/settings/settings-controls";
import { glassPrefsStore } from "@/modules/settings/glass-settings";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import { useAuth } from "@/modules/auth/auth-provider";
import { openChatWallpaperSettings } from "@/modules/messaging/chat-wallpaper-events";
import { visibleLocaleOptions } from "@/modules/i18n/locale-catalog";
import {
  APP_COLOR_MODES,
  APP_THEMES,
  EDITOR_FONT_SIZES,
  EDITOR_TAB_SIZES,
  isDefaultAppearance,
  isDefaultEditorPrefs,
  WALLPAPER_INTENSITIES,
  WALLPAPER_PRESETS,
} from "@/modules/theme/appearance-catalog";
import { useAppearance } from "@/modules/theme/appearance-provider";
import {
  setChristmasThemeEnabled,
  useChristmasThemeActive,
} from "@/modules/settings/seasonal-settings";
import { setShowTabLabels, useShowTabLabels } from "@/modules/settings/nav-labels-settings";

function AppearanceControlsBody({
  compact = false,
  onLeave,
}: {
  compact?: boolean;
  /** Fecha o popover antes de abrir outro diálogo por cima. */
  onLeave?: () => void;
}) {
  const { user } = useAuth();
  const {
    prefs,
    editorPrefs,
    isSyncing,
    updateAppearance,
    resetAppearance,
    updateEditorPrefs,
    resetEditorPrefs,
  } = useAppearance();
  const {
    preference: localePreference,
    isSyncing: isLocaleSyncing,
    setLocalePreference,
    t,
  } = useI18n();
  const localeOptions = visibleLocaleOptions(useFeatureFlag("englishLocale"));
  const glassPrefs = glassPrefsStore.useValue();
  const christmasActive = useChristmasThemeActive();
  const showTabLabels = useShowTabLabels();
  const usingDefault =
    isDefaultAppearance(prefs) && isDefaultEditorPrefs(editorPrefs);

  return (
    <div className={compact ? "space-y-4" : "space-y-6"}>
      {/* Idioma da interface */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("common.language")}
          </span>
          {isLocaleSyncing ? (
            <span className="text-[11px] text-[var(--text-secondary)]">{t("common.saving")}</span>
          ) : null}
        </div>
        <div
          role="radiogroup"
          aria-label={t("common.language")}
          className={`grid gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 ${
            localeOptions.length === 3 ? "grid-cols-3" : "grid-cols-2"
          }`}
        >
          {localeOptions.map((option) => {
            const active = localePreference === option.id;
            const label =
              option.id === "system"
                ? t("common.languageSystem")
                : option.nativeLabel;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setLocalePreference(option.id)}
                className={`min-h-9 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-[var(--text-secondary)]">{t("common.languageHint")}</p>
      </div>

      {/* Modo claro / escuro */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("appearance.colorMode")}
          </span>
          {isSyncing ? (
            <span className="text-[11px] text-[var(--text-secondary)]">{t("common.saving")}</span>
          ) : null}
        </div>
        <div
          role="radiogroup"
          aria-label={t("appearance.colorMode")}
          className="grid grid-cols-3 gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1"
        >
          {APP_COLOR_MODES.map((item) => {
            const active = prefs.colorMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => updateAppearance({ colorMode: item.id })}
                className={`min-h-9 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t(item.label)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Liquid glass (por dispositivo) */}
      <ToggleRow
        label={t("appearance.glass")}
        description={t("appearance.glassHint")}
        checked={glassPrefs.enabled}
        onChange={(enabled) => glassPrefsStore.update({ enabled })}
      />

      {/* Tema natalino (por dispositivo) */}
      <ToggleRow
        label={t("appearance.christmas")}
        description={t("appearance.christmasHint")}
        checked={christmasActive}
        onChange={setChristmasThemeEnabled}
      />

      {/* Barra inferior do celular: ícone + nome ou só ícones (por dispositivo) */}
      <ToggleRow
        label={t("appearance.tabLabels")}
        description={t("appearance.tabLabelsHint")}
        checked={showTabLabels}
        onChange={setShowTabLabels}
      />

      {/* Temas globais */}
      <div className="space-y-2">
        <span className="block text-xs font-semibold text-[var(--text-primary)]">
          {t("appearance.colorTheme")}
        </span>
        <div
          className={`grid gap-2 ${
            compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"
          }`}
        >
          {APP_THEMES.map((theme) => {
            const active = prefs.appTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => updateAppearance({ appTheme: theme.id })}
                aria-pressed={active}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                  active
                    ? "border-[var(--accent-primary)] bg-accent-soft/65 text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/50 hover:text-[var(--text-primary)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="flex h-4 w-4 shrink-0 overflow-hidden rounded-full border border-black/10 dark:border-white/20"
                >
                  <span
                    className="h-full w-1/2"
                    style={{ backgroundColor: theme.swatchHex }}
                  />
                  <span
                    className="h-full w-1/2"
                    style={{ backgroundColor: theme.secondaryHex }}
                  />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                    {t(theme.label)}
                  </span>
                  {!compact ? (
                    <span className="block truncate text-[11px] text-[var(--text-secondary)]">
                      {t(theme.description)}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <AccentPicker />

      {/* Papéis de parede leves (CSS + SVG inline) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("appearance.wallpaper")}
          </span>
          <span className="text-[11px] text-[var(--text-secondary)]">
            {t("appearance.lightVectorAndOffline")}
          </span>
        </div>
        <div
          className={`grid gap-2 ${
            compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
          }`}
        >
          {WALLPAPER_PRESETS.map((preset) => {
            const active = prefs.wallpaperPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateAppearance({ wallpaperPreset: preset.id })}
                aria-pressed={active}
                className={`group overflow-hidden rounded-lg border text-left transition-colors ${
                  active
                    ? "border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/40"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`relative h-12 w-full border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] ${preset.previewClass}`}
                >
                  {preset.id !== "minimal_paper" ? (
                    <span
                      className="pointer-events-none absolute inset-0"
                      style={{ backgroundColor: "var(--wp-canvas-overlay)" }}
                    />
                  ) : null}
                  {active ? (
                    <span className="relative z-10 float-right mr-1.5 mt-1.5 rounded-md bg-[var(--accent-primary)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]">
                      {t("appearance.on")}
                    </span>
                  ) : null}
                </div>
                <div className="bg-[var(--bg-surface)] px-2.5 py-2">
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {t(preset.label)}
                  </p>
                  {!compact ? (
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                      {t(preset.description)}
                    </p>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Intensidade do papel de parede */}
      {prefs.wallpaperPreset !== "minimal_paper" ? (
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            {t("appearance.wallpaperStrength")}
          </span>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-1">
            {WALLPAPER_INTENSITIES.map((item) => {
              const active = prefs.wallpaperIntensity === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    updateAppearance({ wallpaperIntensity: item.id })
                  }
                  aria-pressed={active}
                  className={`min-h-8 rounded-lg px-2 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t(item.label)}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Plano de fundo das conversas (salvo no aparelho) */}
      {user ? (
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            {t("chat.wallpaper.titleGlobal")}
          </span>
          <button
            type="button"
            onClick={() => {
              onLeave?.();
              openChatWallpaperSettings();
            }}
            className="flex min-h-11 w-full flex-col items-start justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)]"
          >
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {t("chat.wallpaper.settingsAction")}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t("chat.wallpaper.settingsHint")}
            </span>
          </button>
        </div>
      ) : null}

      {/* Configurações do editor de código */}
      <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("appearance.editorSection")}
          </span>
          <span className="text-[11px] text-[var(--text-secondary)]">
            {t("appearance.appliedToEveryProject")}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t("appearance.fontSize")}
            </span>
            <div
              role="radiogroup"
              aria-label={t("appearance.editorFontSize")}
              className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-1"
            >
              {EDITOR_FONT_SIZES.map((size) => {
                const active = editorPrefs.fontSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateEditorPrefs({ fontSize: size })}
                    className={`min-h-8 rounded-md px-1.5 py-1 font-mono text-xs font-semibold transition-colors ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {size}px
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t("appearance.tabSize2")}
            </span>
            <div
              role="radiogroup"
              aria-label={t("appearance.editorTabSize")}
              className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-1"
            >
              {EDITOR_TAB_SIZES.map((tabSize) => {
                const active = editorPrefs.tabSize === tabSize;
                return (
                  <button
                    key={tabSize}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateEditorPrefs({ tabSize })}
                    className={`min-h-8 rounded-md px-2 py-1 font-mono text-xs font-semibold transition-colors ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tabSize} {t("appearance.spaces")}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={editorPrefs.lineWrapping}
              onChange={(event) =>
                updateEditorPrefs({ lineWrapping: event.target.checked })
              }
              className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
            />
            <span>{t("appearance.wordWrap")}</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={editorPrefs.lineNumbers}
              onChange={(event) =>
                updateEditorPrefs({ lineNumbers: event.target.checked })
              }
              className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
            />
            <span>{t("appearance.lineNumbers")}</span>
          </label>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <span className="text-[11px] text-[var(--text-secondary)]">
          {t("appearance.savedAutomaticallyOnThisDeviceAnd")}
        </span>
        <button
          type="button"
          onClick={() => {
            resetAppearance();
            resetEditorPrefs();
          }}
          disabled={usingDefault}
          className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("appearance.restoreOriginal")}
        </button>
      </div>
    </div>
  );
}

export function AppearanceInlinePanel() {
  return <AppearanceControlsBody compact={false} />;
}

export function AppearanceNavbarControl({
  variant = "icon",
}: {
  variant?: "sidebar" | "icon";
}) {
  const { prefs } = useAppearance();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const hasCustomLook = !isDefaultAppearance(prefs);

  useDialogA11y({
    open,
    containerRef: dialogRef,
    onClose: () => setOpen(false),
  });

  const buttonClassName =
    variant === "sidebar"
      ? `flex h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-[13px] font-medium transition-colors ${
          open
            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        }`
      : `relative inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
          open
            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        }`;

  return (
    <div className={variant === "sidebar" ? "w-full" : "relative"}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("appearance.buttonTitle")}
        title={t("appearance.buttonTitle")}
        className={buttonClassName}
      >
        <span className="inline-flex items-center gap-2">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2L2 7l10 5 10-5-10-5Z" />
            <path d="M2 17l10 5 10-5" />
            <path d="M2 12l10 5 10-5" />
          </svg>
          {variant === "sidebar" ? <span>{t("appearance.buttonTitle")}</span> : null}
        </span>
        {hasCustomLook ? (
          <span
            aria-hidden="true"
            className={
              variant === "sidebar"
                ? "h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
                : "absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]"
            }
          />
        ) : null}
      </button>

      {open && typeof document !== "undefined" ? createPortal((
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("appearance.appearanceAndWallpapers")}
          className="codit-safe-modal fixed inset-0 z-50 flex items-end justify-center bg-black/50 lg:items-end lg:justify-start lg:bg-transparent"
        >
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="absolute inset-0"
          />

          <div
            ref={dialogRef}
            className="relative z-10 max-h-[calc(100dvh-var(--codit-safe-top)-var(--codit-safe-bottom)-1.5rem)] w-full overflow-y-auto rounded-t-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 pb-[calc(1.25rem+var(--codit-safe-bottom))] shadow-sm lg:mb-3 lg:ml-[228px] lg:max-h-[calc(100dvh-2rem)] lg:w-[390px] lg:rounded-lg lg:pb-5"
          >
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  {t("appearance.modalTitle")}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t("appearance.modalSubtitle")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                {t("common.close")}
              </button>
            </div>

            <AppearanceControlsBody compact onLeave={() => setOpen(false)} />
          </div>
        </div>
      ), document.body) : null}
    </div>
  );
}

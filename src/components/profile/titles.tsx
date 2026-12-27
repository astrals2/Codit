"use client";

import { useRef, useState, type CSSProperties } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import type { TitleRow } from "@/lib/supabase/database.types";
import {
  equipTitle,
  formatTitleHint,
  TITLE_RARITY_LABELS,
  type TitleProgress,
} from "@/modules/profiles/titles";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function TitleBadge({
  title,
  compact = false,
}: {
  title: TitleRow;
  compact?: boolean;
}) {
  return (
    <span
      title={`${TITLE_RARITY_LABELS[title.rarity]} · ${title.description}`}
      style={{ "--title-color": title.color } as CSSProperties}
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--title-color)_55%,transparent)] bg-[color-mix(in_srgb,var(--title-color)_16%,transparent)] font-semibold text-[color-mix(in_srgb,var(--title-color)_45%,var(--text-primary))] ${compact ? "min-h-7 px-3 text-xs" : "min-h-9 px-3.5 text-sm"}`}
    >
      <span aria-hidden="true">{title.icon}</span>
      <span className="truncate">{title.name}</span>
      <span className="sr-only">({TITLE_RARITY_LABELS[title.rarity]})</span>
    </span>
  );
}

export function TitlesModal({
  userId,
  catalog,
  progress,
  isLoading,
  onClose,
  onChanged,
}: {
  userId: string;
  catalog: readonly TitleRow[];
  progress: TitleProgress | null;
  isLoading: boolean;
  onClose: () => void;
  onChanged: () => unknown;
}) {
  const { t } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  const unlockedIds = new Set(progress?.unlocked.map((item) => item.title_id));
  const unlocked = catalog.filter((title) => unlockedIds.has(title.id));
  const locked = catalog.filter((title) => !unlockedIds.has(title.id));

  async function toggle(titleId: string, equipped: boolean) {
    setBusyId(titleId);
    setError(null);
    try {
      await equipTitle(userId, equipped ? null : titleId);
      await onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("titles.couldNotUpdateYourTitle"),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/65 sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titles-modal-title"
        className="codit-rise max-h-[88dvh] w-full max-w-lg space-y-5 overflow-y-auto rounded-t-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="titles-modal-title"
            className="text-lg font-bold text-[var(--text-primary)]"
          >
            {t("profileHero.myTitles")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-[var(--status-error)]">
            {error}
          </p>
        ) : null}

        {isLoading ? (
          <p role="status" className="text-sm text-[var(--text-muted)]">
            {t("titles.loadingTitles")}
          </p>
        ) : !progress ? (
          <p role="alert" className="text-sm text-[var(--text-secondary)]">
            {t("titles.couldNotLoadYourTitlesCheck")}
          </p>
        ) : (
          <>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t("titles.unlocked")} ({unlocked.length})
              </h3>
              {unlocked.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">
                  {t("titles.noneYetCreateAProjectOr")}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {unlocked.map((title) => {
                    const equipped = progress.active_title_id === title.id;
                    return (
                      <li
                        key={title.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0 space-y-1">
                          <TitleBadge title={title} compact />
                          <p className="text-xs text-[var(--text-muted)]">
                            {TITLE_RARITY_LABELS[title.rarity]} ·{" "}
                            {title.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          aria-pressed={equipped}
                          aria-label={`${equipped ? t("titles.unequip") : t("titles.equip")} ${title.name}`}
                          onClick={() => void toggle(title.id, equipped)}
                          className="inline-flex min-h-10 shrink-0 items-center rounded-xl border border-[var(--border-strong)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-transform active:scale-[0.97] disabled:opacity-60 aria-pressed:border-[var(--accent-primary)] aria-pressed:bg-[var(--accent-soft)]"
                        >
                          {equipped ? t("titles.unequip") : t("titles.equip")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {locked.length > 0 ? (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("titles.locked")} ({locked.length})
                </h3>
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {locked.map((title) => (
                    <li key={title.id} className="flex items-start gap-3 py-2.5">
                      <span aria-hidden="true" className="opacity-40 grayscale">
                        {title.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-muted)]">
                          {title.name} · {TITLE_RARITY_LABELS[title.rarity]}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {formatTitleHint(title, progress.metrics)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

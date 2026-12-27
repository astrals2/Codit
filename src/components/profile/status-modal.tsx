"use client";

import { useRef, useState } from "react";
import { PresenceGlyph } from "@/components/profile/presence-indicators";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import {
  ACTIVITY_NAME_MAX,
  activityPrefsStore,
} from "@/modules/profiles/activity";
import {
  computeStatusExpiry,
  PRESENCE_PREFERENCE_OPTIONS,
  STATUS_EMOJI_MAX,
  STATUS_EXPIRY_OPTIONS,
  STATUS_TEXT_MAX,
  type PresencePreference,
  type StatusExpiryOption,
} from "@/modules/profiles/presence";
import { saveProfilePresence } from "@/modules/profiles/presence-store";
import { useI18n } from "@/modules/i18n/i18n-provider";

const QUICK_EMOJIS = ["💻", "📚", "🚀", "🎧", "☕", "🌙"];

const FIELD =
  "min-h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none";

export function StatusModal({
  userId,
  initialPresence,
  initialText,
  initialEmoji,
  onClose,
  onSaved,
}: {
  userId: string;
  initialPresence: PresencePreference;
  initialText: string;
  initialEmoji: string;
  onClose: () => void;
  onSaved: () => unknown;
}) {
  const { t } = useI18n();
  const [presence, setPresence] = useState(initialPresence);
  const [text, setText] = useState(initialText);
  const [emoji, setEmoji] = useState(initialEmoji);
  const [expiry, setExpiry] = useState<StatusExpiryOption>("never");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [activity, setActivity] = useState(() => {
    const prefs = activityPrefsStore.read();
    return prefs.ownerId === userId
      ? prefs
      : { ownerId: userId, manualGame: "" };
  });
  const showActivity = useFeatureFlag("gamePresence");

  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  async function save(nextText: string, nextEmoji: string) {
    setSaving(true);
    setError(null);
    try {
      await saveProfilePresence(userId, {
        presence,
        text: nextText,
        emoji: nextEmoji,
        expiresAt: computeStatusExpiry(expiry),
      });
      // Depois da presença, para "invisível" valer antes de publicar o jogo.
      activityPrefsStore.write(activity);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("status.couldNotSaveYourStatus"),
      );
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/65 sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="status-modal-title"
        className="codit-rise max-h-[88dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="status-modal-title"
            className="text-lg font-bold text-[var(--text-primary)]"
          >
            {t("profileHero.setStatus")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t("common.close")}
          </button>
        </div>

        <div className="flex gap-2">
          <label className="w-16 shrink-0 space-y-1 text-xs font-medium text-[var(--text-secondary)]">
            Emoji
            <input
              value={emoji}
              maxLength={STATUS_EMOJI_MAX}
              onChange={(event) => setEmoji(event.target.value)}
              className={`${FIELD} text-center`}
            />
          </label>
          <label className="min-w-0 flex-1 space-y-1 text-xs font-medium text-[var(--text-secondary)]">
            <span className="flex justify-between gap-2">
              <span>{t("status.text")}</span>
              <span className="tabular-nums">
                {text.length}/{STATUS_TEXT_MAX}
              </span>
            </span>
            <input
              value={text}
              maxLength={STATUS_TEXT_MAX}
              onChange={(event) => setText(event.target.value)}
              placeholder={t("status.whatAreYouWorkingOn")}
              className={FIELD}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2" aria-label={t("statusModal.suggestedEmojis")} role="group">
          {QUICK_EMOJIS.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={emoji === item}
              onClick={() => setEmoji(item)}
              className="h-10 w-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-base transition-transform active:scale-90 aria-pressed:border-[var(--accent-primary)]"
            >
              {item}
            </button>
          ))}
        </div>

        <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
          {t("status.clearStatusAfter")}
          <select
            value={expiry}
            onChange={(event) =>
              setExpiry(event.target.value as StatusExpiryOption)
            }
            className={FIELD}
          >
            {STATUS_EXPIRY_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
        </label>

        {showActivity ? (
          <div className="space-y-2">
            <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
              {t("status.currentGame")}
              <input
                value={activity.manualGame}
                maxLength={ACTIVITY_NAME_MAX}
                onChange={(event) =>
                  setActivity({ ...activity, manualGame: event.target.value })
                }
                placeholder={t("status.whatAreYouPlaying")}
                aria-describedby="activity-hint"
                className={FIELD}
              />
            </label>
            <p id="activity-hint" className="text-xs text-[var(--text-secondary)]">
              {t("status.shownOnYourProfileWhileYou")}
            </p>
          </div>
        ) : null}

        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
            {t("status.presence")}
          </legend>
          {PRESENCE_PREFERENCE_OPTIONS.map((option) => (
            <label
              key={option.id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-subtle)] px-3 py-2 has-[:checked]:border-[var(--accent-primary)] has-[:checked]:bg-[var(--accent-soft)]"
            >
              <input
                type="radio"
                name="presence"
                value={option.id}
                checked={presence === option.id}
                onChange={() => setPresence(option.id)}
                className="sr-only"
              />
              <PresenceGlyph
                presence={option.id === "invisible" ? "offline" : option.id}
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-primary)]">
                  {t(option.labelKey)}
                </span>
                <span className="block text-xs text-[var(--text-muted)]">
                  {t(option.descriptionKey)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        {error ? (
          <p role="alert" className="text-sm text-[var(--status-error)]">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save("", "")}
            className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-strong)] px-4 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-60"
          >
            {t("status.clearText")}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(text, emoji)}
            className="inline-flex min-h-11 items-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] disabled:opacity-60"
          >
            {saving ? t("common.saving") : t("status.saveStatus")}
          </button>
        </div>
      </div>
    </div>
  );
}

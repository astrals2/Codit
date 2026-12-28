"use client";

import {
  SecondaryButton,
  SettingsGroupTitle,
  SettingsPanel,
  SliderRow,
  ToggleRow,
} from "@/components/settings/settings-controls";
import { playUiSound, type UiFeedbackEvent } from "@/lib/feedback/ui-feedback";
import {
  feedbackPrefsStore,
  isDefaultFeedbackPrefs,
  type FeedbackSoundCategory,
} from "@/modules/settings/feedback-settings";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

const CATEGORY_ROWS: ReadonlyArray<{
  key: FeedbackSoundCategory;
  label: TranslationKey;
  description: TranslationKey;
  sample: UiFeedbackEvent;
}> = [
  {
    key: "messages",
    label: "nav.messages",
    description: "feedbackSettings.sendingReceivingAndBeingMentioned",
    sample: "receive",
  },
  {
    key: "calls",
    label: "feedbackSettings.calls",
    description: "feedbackSettings.joiningLeavingMutingAndUnmuting",
    sample: "callJoin",
  },
  {
    key: "learning",
    label: "feedbackSettings.learning",
    description: "feedbackSettings.testPassedLessonFinishedAndLevel",
    sample: "complete",
  },
  {
    key: "interface",
    label: "feedbackSettings.clicks",
    description: "feedbackSettings.aVerySoftTickOnEach",
    sample: "toggleOn",
  },
];

let lastPreviewAt = 0;

function previewVolume(volume: number) {
  const now = Date.now();
  if (now - lastPreviewAt < 120) {
    return;
  }
  lastPreviewAt = now;
  playUiSound("tap", volume);
}

export function FeedbackSettingsPanel() {
  const { t } = useI18n();
  const prefs = feedbackPrefsStore.useValue();
  const soundsOff = !prefs.soundsEnabled;

  return (
    <SettingsPanel
      title={t("feedbackSettings.soundsAndVibration")}
      description={t("feedbackSettings.shortSoundsMadeOnTheDevice")}
      actions={
        <SecondaryButton
          onClick={() => feedbackPrefsStore.reset()}
          disabled={isDefaultFeedbackPrefs(prefs)}
        >
          {t("voiceVideoSettings.restoreDefaults")}
        </SecondaryButton>
      }
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <ToggleRow
          label={t("feedbackSettings.interfaceSounds")}
          description={t("feedbackSettings.turningThisOffMutesEveryCategory")}
          checked={prefs.soundsEnabled}
          onChange={(soundsEnabled) =>
            feedbackPrefsStore.update({ soundsEnabled })
          }
        />
        <SliderRow
          label={t("voiceVideoSettings.volume")}
          value={prefs.volume}
          min={0}
          max={100}
          step={5}
          unit="%"
          disabled={soundsOff}
          onChange={(volume) => {
            feedbackPrefsStore.update({ volume });
            previewVolume(volume);
          }}
        />
      </div>

      <SettingsGroupTitle>{t("feedbackSettings.categories")}</SettingsGroupTitle>
      <div className="grid gap-3 lg:grid-cols-2">
        {CATEGORY_ROWS.map((row) => (
          <div key={row.key} className="flex items-stretch gap-2">
            <div className="min-w-0 flex-1">
              <ToggleRow
                label={t(row.label)}
                description={t(row.description)}
                checked={prefs[row.key]}
                disabled={soundsOff}
                onChange={(enabled) =>
                  feedbackPrefsStore.update({ [row.key]: enabled })
                }
              />
            </div>
            <button
              type="button"
              onClick={() => playUiSound(row.sample, prefs.volume)}
              disabled={soundsOff || prefs.volume === 0}
              aria-label={t("feedbackSettings.listenTo", { name: t(row.label) })}
              title={t("feedbackSettings.listen")}
              className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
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
                <path d="M11 5 6 9H2v6h4l5 4V5z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M19 5a10 10 0 0 1 0 14" />
              </svg>
            </button>
          </div>
        ))}
      </div>

      <SettingsGroupTitle>{t("feedbackSettings.vibration")}</SettingsGroupTitle>
      <div className="grid gap-3 lg:grid-cols-2">
        <ToggleRow
          label={t("feedbackSettings.vibrateOnInteraction")}
          description={t("feedbackSettings.shortTapsWhenYouSwitchOptions")}
          checked={prefs.haptics}
          onChange={(haptics) => feedbackPrefsStore.update({ haptics })}
        />
      </div>
    </SettingsPanel>
  );
}

"use client";

import {
  SecondaryButton,
  SelectRow,
  SettingsPanel,
  ToggleRow,
} from "@/components/settings/settings-controls";
import {
  accessibilityPrefsStore,
  FONT_SCALE_OPTIONS,
  type FontScale,
  isDefaultAccessibilityPrefs,
  normalizeAccessibilityPrefs,
} from "@/modules/settings/accessibility-settings";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

const FONT_SCALE_LABELS: Record<FontScale, TranslationKey> = {
  90: "accessibilitySettings.compact",
  100: "accessibilitySettings.default100",
  112: "accessibilitySettings.large",
  125: "accessibilitySettings.larger",
  150: "accessibilitySettings.maximum150",
};

export function AccessibilitySettingsPanel() {
  const { t } = useI18n();
  const prefs = accessibilityPrefsStore.useValue();

  return (
    <SettingsPanel
      title={t("accessibilitySettings.title")}
      description={t("accessibilitySettings.theseSettingsApplyToTheWhole")}
      actions={
        <SecondaryButton
          onClick={() => accessibilityPrefsStore.reset()}
          disabled={isDefaultAccessibilityPrefs(prefs)}
        >
          {t("voiceVideoSettings.restoreDefaults")}
        </SecondaryButton>
      }
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <SelectRow
          label={t("accessibilitySettings.textSize")}
          description={t("accessibilitySettings.makesAllTextAndSpacingLarger")}
          value={String(prefs.fontScale)}
          options={FONT_SCALE_OPTIONS.map((size) => ({
            value: String(size),
            label: t(FONT_SCALE_LABELS[size]),
          }))}
          onChange={(value) =>
            accessibilityPrefsStore.write(
              normalizeAccessibilityPrefs({
                ...prefs,
                fontScale: Number(value),
              }),
            )
          }
        />
        <ToggleRow
          label={t("accessibilitySettings.reduceAnimations")}
          description={t("accessibilitySettings.removesTransitionsAndMovementAlreadyAutomatic")}
          checked={prefs.reduceMotion}
          onChange={(reduceMotion) =>
            accessibilityPrefsStore.update({ reduceMotion })
          }
        />
        <ToggleRow
          label={t("accessibilitySettings.highContrast")}
          description={t("accessibilitySettings.strongerBordersAndDarkerSecondaryText")}
          checked={prefs.highContrast}
          onChange={(highContrast) =>
            accessibilityPrefsStore.update({ highContrast })
          }
        />
        <ToggleRow
          label={t("accessibilitySettings.underline")}
          description={t("accessibilitySettings.linksInTextAreAlwaysUnderlined")}
          checked={prefs.underlineLinks}
          onChange={(underlineLinks) =>
            accessibilityPrefsStore.update({ underlineLinks })
          }
        />
        <ToggleRow
          label={t("accessibilitySettings.strongerFocusHighlight")}
          description={t("accessibilitySettings.thickerOutlineWhenYouNavigateBy")}
          checked={prefs.strongFocusRing}
          onChange={(strongFocusRing) =>
            accessibilityPrefsStore.update({ strongFocusRing })
          }
        />
      </div>
    </SettingsPanel>
  );
}

"use client";

import { useState } from "react";
import {
  SecondaryButton,
  SettingsPanel,
  ToggleRow,
} from "@/components/settings/settings-controls";
import { LEGAL_DOCS_VERSION } from "@/lib/legal";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  setStudyPresenceEnabled,
  useStudyPresenceEnabled,
} from "@/modules/profiles/study-presence";
import {
  clearLocalDeviceData,
  privacyControlsStore,
  recordErrorTelemetryDecision,
} from "@/modules/settings/privacy-settings";

export function PrivacyControlsPanel({
  onOpenProfile,
}: {
  onOpenProfile: () => void;
}) {
  const controls = privacyControlsStore.useValue();
  const { user } = useAuth();
  const { t } = useI18n();
  const studyPresence = useStudyPresenceEnabled(user?.id);
  const [confirmingClear, setConfirmingClear] = useState(false);

  function handleClear() {
    clearLocalDeviceData();
    window.location.reload();
  }

  return (
    <SettingsPanel
      title={t("privacyControls.privacyControls")}
      description={t("privacyControls.decideWhatLeavesThisDeviceThese")}
    >
      <div className="grid gap-3 lg:grid-cols-2">
        <ToggleRow
          label={t("privacyControls.sendErrorReports")}
          description={t("privacyControls.offUntilYouChooseTheyHelp")}
          checked={controls.errorTelemetry}
          onChange={(errorTelemetry) =>
            recordErrorTelemetryDecision(errorTelemetry, LEGAL_DOCS_VERSION)
          }
        />
        <ToggleRow
          label={t("privacyControls.hideMessageTextInAlerts")}
          description={t("privacyControls.systemAlertsShowOnlyWhoWrote")}
          checked={controls.hideMessagePreview}
          onChange={(hideMessagePreview) =>
            privacyControlsStore.update({ hideMessagePreview })
          }
        />
        {user ? (
          <ToggleRow
            label={t("today.presence.settingLabel")}
            description={t("today.presence.settingHint")}
            checked={studyPresence}
            onChange={(enabled) => setStudyPresenceEnabled(user.id, enabled)}
          />
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t("privacyControls.emailOnThePublicProfile")}
          </p>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t("privacyControls.chooseWhetherOtherPeopleCanSee")}
          </p>
        </div>
        <SecondaryButton onClick={onOpenProfile}>
          {t("auth.goToProfile")}
        </SecondaryButton>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {t("privacyControls.clearPreferencesSavedOnThisDevice")}
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("privacyControls.deletesThemeVoiceAccessibilityEditorLayout")}
            </p>
          </div>
          {confirmingClear ? null : (
            <SecondaryButton onClick={() => setConfirmingClear(true)}>
              {t("privacyControls.clearLocalData")}
            </SecondaryButton>
          )}
        </div>
        {confirmingClear ? (
          <div
            role="group"
            aria-label={t("privacyControls.confirmClearingLocalData")}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-error)]/35 bg-[var(--status-error)]/5 px-3 py-2.5"
          >
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {t("privacyControls.deleteLocalPreferencesNowThePage")}
            </p>
            <div className="flex gap-2">
              <SecondaryButton onClick={() => setConfirmingClear(false)}>
                {t("common.cancel")}
              </SecondaryButton>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex min-h-9 items-center justify-center rounded-xl bg-[var(--status-error)] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              >
                {t("privacyControls.confirmCleanup")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </SettingsPanel>
  );
}

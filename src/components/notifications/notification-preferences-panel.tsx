"use client";

import { BatterySettingsRow } from "@/components/native/battery-settings-row";
import { CloseToTrayRow } from "@/components/native/close-to-tray-row";
import { DailyGoalPicker } from "@/components/today/daily-goal-picker";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { useEffect } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { isCapacitorNative } from "@/lib/native-oauth";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { syncStudyReminderPrefs } from "@/modules/gamification/study-reminder-service";
import {
  isDefaultNotificationPreferences,
  NOTIFICATION_CATEGORY_CATALOG,
} from "@/modules/notifications/notification-schemas";
import { backgroundAlertsInviteStore } from "@/modules/notifications/background-alerts";
import { useNotifications } from "@/modules/notifications/notifications-provider";

export function NotificationPreferencesPanel({
  compact = false,
}: {
  compact?: boolean;
}) {
  const {
    prefs,
    isSyncingPrefs,
    browserPermission,
    webPushSupported,
    webPushActive,
    webPushConfigStatus,
    webPushLastError,
    conversationTitlesById,
    updatePrefs,
    setCategoryEnabled,
    toggleMuteAll,
    toggleConversationMute,
    requestBrowserPermission,
    resetPrefs,
  } = useNotifications();

  const { t } = useI18n();
  const isDefault = isDefaultNotificationPreferences(prefs);

  // Lembrete push do servidor: espelha o toggle e o horário do lembrete diário.
  const serverReminderOn =
    prefs.dailyReminderEnabled && !prefs.muteAll && prefs.categories.streaks;
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    void syncStudyReminderPrefs(client, {
      enabled: serverReminderOn && !isCapacitorNative(),
      localTime: prefs.dailyReminderTime,
      tzOffsetMinutes: -new Date().getTimezoneOffset(),
    });
  }, [serverReminderOn, prefs.dailyReminderTime]);

  function handleBrowserToggle() {
    if (browserPermission === "default") {
      void requestBrowserPermission();
      return;
    }
    if (prefs.browserPushEnabled) {
      backgroundAlertsInviteStore.update({ answered: true });
    }
    updatePrefs({ browserPushEnabled: !prefs.browserPushEnabled });
  }

  function handleDailyReminderToggle() {
    if (prefs.dailyReminderEnabled) {
      updatePrefs({ dailyReminderEnabled: false });
      return;
    }
    if (browserPermission === "default") {
      void requestBrowserPermission().then((result) => {
        if (result === "granted") {
          updatePrefs({ dailyReminderEnabled: true });
        }
      });
      return;
    }
    updatePrefs({ dailyReminderEnabled: true });
  }

  return (
    <div className={compact ? "space-y-4" : "space-y-5"}>
      {/* Mudo global */}
      <div
        className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
          prefs.muteAll
            ? "border-[var(--status-warning)]/50 bg-[var(--status-warning)]/10"
            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50"
        }`}
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-bold text-[var(--text-primary)] sm:text-sm">
            {t("notificationPreferences.quietModeMuteEverything")}
          </p>
          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] sm:text-xs">
            {t("notificationPreferences.mutesOnScreenAlertsSoundsAnd")}
          </p>
        </div>
        <ToggleSwitch
          checked={prefs.muteAll}
          label={t("notificationPreferences.turnGlobalQuietModeOnOr")}
          onChange={toggleMuteAll}
        />
      </div>

      {/* Canais de entrega */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("notificationPreferences.howToShowAlerts")}
          </span>
          {isSyncingPrefs ? (
            <span className="text-[11px] text-[var(--text-secondary)]">{t("notificationPreferences.saving")}</span>
          ) : null}
        </div>

        <div className="divide-y divide-[color:var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("notificationPreferences.onScreenPopUps")}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t("notificationPreferences.quickCardsWhenSomethingHappensWhile")}
              </p>
            </div>
            <ToggleSwitch
              checked={prefs.toastEnabled && !prefs.muteAll}
              disabled={prefs.muteAll}
              label={t("notificationPreferences.showOnScreenPopUps")}
              onChange={() =>
                updatePrefs({ toastEnabled: !prefs.toastEnabled })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("notificationPreferences.alertSounds")}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t("notificationPreferences.aShortSoundForNewNotifications")}
              </p>
            </div>
            <ToggleSwitch
              checked={prefs.soundEnabled && !prefs.muteAll}
              disabled={prefs.muteAll}
              label={t("notificationPreferences.playNotificationSounds")}
              onChange={() =>
                updatePrefs({ soundEnabled: !prefs.soundEnabled })
              }
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("notificationPreferences.systemNotifications")}
                </p>
                {webPushActive && !prefs.muteAll ? (
                  <span className="rounded-md bg-[var(--accent-primary)]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                    {t("notificationPreferences.webPushOn")}
                  </span>
                ) : webPushConfigStatus === "missing_vapid" ? (
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                    {t("notificationPreferences.webPushNotSetUp")}
                  </span>
                ) : webPushSupported &&
                  prefs.browserPushEnabled &&
                  !prefs.muteAll &&
                  browserPermission === "granted" &&
                  webPushLastError ? (
                  <span className="rounded-md bg-[var(--status-warning)]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--status-warning)] dark:text-[var(--status-warning)]">
                    {t("notificationPreferences.webPushSubscriptionPending")}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {browserPermission === "unsupported"
                  ? t("notificationPreferences.unavailableInThisEnvironment")
                  : browserPermission === "denied"
                    ? t("notificationPreferences.permissionBlockedInTheSystemSettings")
                    : webPushConfigStatus === "missing_vapid"
                      ? t("notificationPreferences.localAlertsWorkWhileCoditIs")
                      : webPushSupported
                        ? webPushLastError &&
                          prefs.browserPushEnabled &&
                          !prefs.muteAll
                          ? t("notificationPreferences.couldNotFinishTheWebPush")
                          : t("notificationPreferences.getMessagesCallsAndAlertsEven")
                        : t("notificationPreferences.showsAlertsOutsideCoditWhileThe")}
              </p>
            </div>
            {browserPermission === "default" ? (
              <button
                type="button"
                onClick={handleBrowserToggle}
                disabled={prefs.muteAll}
                className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t("connect.allow")}
              </button>
            ) : (
              <ToggleSwitch
                checked={
                  prefs.browserPushEnabled &&
                  !prefs.muteAll &&
                  browserPermission === "granted"
                }
                disabled={
                  prefs.muteAll ||
                  browserPermission === "unsupported" ||
                  browserPermission === "denied"
                }
                label={t("notificationPreferences.turnOnSystemNotifications")}
                onChange={handleBrowserToggle}
              />
            )}
          </div>

          <BatterySettingsRow />
          <CloseToTrayRow />

          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {t("notificationPreferences.hideContentInPushNotifications")}
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {t("notificationPreferences.showsAGenericAlertWithNo")}
              </p>
            </div>
            <ToggleSwitch
              checked={prefs.hidePushPreview}
              disabled={prefs.muteAll || !prefs.browserPushEnabled}
              label={t("notificationPreferences.hideContentInPushNotifications")}
              onChange={() =>
                updatePrefs({ hidePushPreview: !prefs.hidePushPreview })
              }
            />
          </div>

          <div className="space-y-2.5 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("notificationPreferences.dailyStudyAndStreakReminder")}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {t("notificationPreferences.optionalLocalNotificationAtTheTime")}
                </p>
              </div>
              <ToggleSwitch
                checked={prefs.dailyReminderEnabled && !prefs.muteAll}
                disabled={
                  prefs.muteAll ||
                  browserPermission === "unsupported" ||
                  browserPermission === "denied"
                }
                label={t("notificationPreferences.turnOnTheDailyStudyAnd")}
                onChange={handleDailyReminderToggle}
              />
            </div>

            {prefs.dailyReminderEnabled && !prefs.muteAll ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                <label
                  htmlFor="codit-daily-reminder-time"
                  className="text-xs font-medium text-[var(--text-primary)]"
                >
                  {t("notificationPreferences.reminderTime")}
                </label>
                <input
                  id="codit-daily-reminder-time"
                  type="time"
                  value={prefs.dailyReminderTime}
                  onChange={(event) => {
                    const nextTime = event.target.value;
                    if (nextTime) {
                      updatePrefs({ dailyReminderTime: nextTime });
                    }
                  }}
                  className="min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <p className="basis-full text-[11px] text-[var(--text-secondary)]">
                  {t("gamePlus.reminder.serverHint")}
                </p>
              </div>
            ) : null}

            <DailyGoalPicker />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <label
                htmlFor="codit-quiet-hours-toggle"
                className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]"
              >
                <input
                  id="codit-quiet-hours-toggle"
                  type="checkbox"
                  checked={prefs.quietHoursEnabled}
                  disabled={prefs.muteAll}
                  onChange={(event) =>
                    updatePrefs({
                      quietHoursEnabled: event.target.checked,
                      quietHoursTimezone:
                        Intl.DateTimeFormat().resolvedOptions().timeZone ||
                        "UTC",
                    })
                  }
                />
                {t("notificationPreferences.quietHoursPushVoiceCallsStill")}
              </label>
              {prefs.quietHoursEnabled && !prefs.muteAll ? (
                <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-primary)]">
                  <label htmlFor="codit-quiet-hours-start" className="sr-only">
                    {t("notificationPreferences.startOfQuietHours")}
                  </label>
                  <input
                    id="codit-quiet-hours-start"
                    type="time"
                    value={prefs.quietHoursStart}
                    onChange={(event) => {
                      if (event.target.value) {
                        updatePrefs({ quietHoursStart: event.target.value });
                      }
                    }}
                    className="min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <span aria-hidden="true">{t("notificationPreferences.to")}</span>
                  <label htmlFor="codit-quiet-hours-end" className="sr-only">
                    {t("notificationPreferences.endOfQuietHours")}
                  </label>
                  <input
                    id="codit-quiet-hours-end"
                    type="time"
                    value={prefs.quietHoursEnd}
                    onChange={(event) => {
                      if (event.target.value) {
                        updatePrefs({ quietHoursEnd: event.target.value });
                      }
                    }}
                    className="min-h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Categorias individuais */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("notificationPreferences.chooseWhatShowsUpAndWhat")}
          </span>
        </div>

        <div className="divide-y divide-[color:var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
          {NOTIFICATION_CATEGORY_CATALOG.map((item) => {
            const enabled = prefs.categories[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t(item.label)}
                    </p>
                    {prefs.muteAll || !enabled ? (
                      <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                        {t("notificationPreferences.muted")}
                      </span>
                    ) : null}
                  </div>
                  {!compact ? (
                    <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      {t(item.description)}
                    </p>
                  ) : null}
                </div>

                <ToggleSwitch
                  checked={enabled && !prefs.muteAll}
                  disabled={prefs.muteAll}
                  label={t(enabled ? "notificationPreferences.muteItem" : "notificationPreferences.enableItem", { item: t(item.label) })}
                  onChange={() => setCategoryEnabled(item.key, !enabled)}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Conversas mutadas individualmente */}
      {prefs.mutedConversationIds.length > 0 ? (
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            {t("notificationPreferences.mutedConversations")} ({prefs.mutedConversationIds.length})
          </span>
          <div className="space-y-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-2.5">
            {prefs.mutedConversationIds.map((conversationId) => {
              const title =
                conversationTitlesById[conversationId] ??
                t("notificationPreferences.conversationId", { id: conversationId.slice(0, 8) });
              return (
                <div
                  key={conversationId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2"
                >
                  <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {title}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleConversationMute(conversationId)}
                    className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                  >
                    {t("admin.announcements.resume")}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <span className="text-[11px] text-[var(--text-secondary)]">
          {t("appearance.savedAutomaticallyOnThisDeviceAnd")}
        </span>
        <button
          type="button"
          onClick={resetPrefs}
          disabled={isDefault}
          className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("appearance.reset")}
        </button>
      </div>
    </div>
  );
}

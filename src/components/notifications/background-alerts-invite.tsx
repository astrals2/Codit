"use client";

import { Button } from "@/components/ui/button";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  backgroundAlertsInviteStore,
  shouldOfferBackgroundAlerts,
} from "@/modules/notifications/background-alerts";
import { useNotifications } from "@/modules/notifications/notifications-provider";
import { shouldPromptForNativeNotificationPermission } from "@/modules/notifications/system-notifications";

/** Convite para receber ligações com o Codit em segundo plano no navegador. */
export function BackgroundAlertsInvite() {
  const { t } = useI18n();
  const {
    prefs,
    prefsHydrated,
    browserPermission,
    updatePrefs,
    requestBrowserPermission,
  } = useNotifications();
  const { answered } = backgroundAlertsInviteStore.useValue();

  if (
    !prefsHydrated ||
    // No Android e no desktop o próprio sistema pergunta ao entrar.
    shouldPromptForNativeNotificationPermission() ||
    !shouldOfferBackgroundAlerts({
      prefs,
      permission: browserPermission,
      answered,
    })
  ) {
    return null;
  }

  const enable = () => {
    if (browserPermission === "granted") {
      updatePrefs({ browserPushEnabled: true });
      return;
    }
    void requestBrowserPermission();
  };

  return (
    <section
      aria-label={t("notifications.invite.title")}
      className="mx-2 mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
    >
      <p className="text-sm font-semibold text-[var(--text-primary)]">
        {t("notifications.invite.title")}
      </p>
      <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
        {t("notifications.invite.body")}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <Button size="sm" onClick={enable}>
          {t("notifications.invite.enable")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => backgroundAlertsInviteStore.update({ answered: true })}
        >
          {t("notifications.invite.dismiss")}
        </Button>
      </div>
    </section>
  );
}

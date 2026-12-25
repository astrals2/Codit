// No navegador só um clique libera os avisos do sistema, e sem eles ninguém vê
// que estão ligando com o Codit em segundo plano: o app convida a ligá-los.

import type { NotificationPreferences } from "@/modules/notifications/notification-schemas";
import type { BrowserNotificationPermission } from "@/modules/notifications/provider/notifications-types";
import {
  createDevicePrefsStore,
  readBoolean,
} from "@/modules/settings/device-prefs-store";

/** Uma resposta por aparelho: quem recusou não é convidado de novo. */
export const backgroundAlertsInviteStore = createDevicePrefsStore<{
  answered: boolean;
}>({
  key: "codit:background-alerts-invite:v1",
  defaults: { answered: false },
  normalize: (raw) => ({
    answered: readBoolean(
      (raw as { answered?: unknown } | null)?.answered,
      false,
    ),
  }),
});

export function shouldOfferBackgroundAlerts({
  prefs,
  permission,
  answered,
}: {
  prefs: Pick<NotificationPreferences, "muteAll" | "browserPushEnabled">;
  permission: BrowserNotificationPermission;
  answered: boolean;
}): boolean {
  return (
    !answered &&
    !prefs.muteAll &&
    // Num navegador novo a preferência já vem ligada da conta, sem a permissão.
    (permission === "default" ||
      (permission === "granted" && !prefs.browserPushEnabled))
  );
}

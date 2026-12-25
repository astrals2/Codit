import { describe, expect, it } from "vitest";
import { shouldOfferBackgroundAlerts } from "@/modules/notifications/background-alerts";
import { createDefaultNotificationPreferences } from "@/modules/notifications/notification-schemas";

const prefs = createDefaultNotificationPreferences();

describe("convite para ligar os avisos do sistema", () => {
  it("aparece enquanto a pessoa não respondeu", () => {
    const offer = (permission: "default" | "granted") =>
      shouldOfferBackgroundAlerts({ prefs, permission, answered: false });
    expect(offer("default")).toBe(true);
    expect(offer("granted")).toBe(true);
  });

  it("respeita quem já respondeu, silenciou tudo ou bloqueou no navegador", () => {
    expect(
      shouldOfferBackgroundAlerts({
        prefs,
        permission: "default",
        answered: true,
      }),
    ).toBe(false);
    expect(
      shouldOfferBackgroundAlerts({
        prefs: { ...prefs, muteAll: true },
        permission: "default",
        answered: false,
      }),
    ).toBe(false);
    for (const permission of ["denied", "unsupported"] as const) {
      expect(
        shouldOfferBackgroundAlerts({ prefs, permission, answered: false }),
      ).toBe(false);
    }
  });

  it("aparece num navegador novo, onde a conta já vem com a preferência ligada", () => {
    expect(
      shouldOfferBackgroundAlerts({
        prefs: { ...prefs, browserPushEnabled: true },
        permission: "default",
        answered: false,
      }),
    ).toBe(true);
  });

  it("some quando os avisos já estão ligados", () => {
    expect(
      shouldOfferBackgroundAlerts({
        prefs: { ...prefs, browserPushEnabled: true },
        permission: "granted",
        answered: false,
      }),
    ).toBe(false);
  });
});

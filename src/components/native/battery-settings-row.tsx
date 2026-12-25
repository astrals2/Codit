"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  isNativeBatteryRestricted,
  openNativeAppSettings,
} from "@/lib/codit-native-bridge";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** A pessoa muda isso fora do app: relê quando ela volta. */
function subscribe(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Android com economia de bateria ligada para o Codit; some depois de liberado. */
export function BatterySettingsRow() {
  const { t } = useI18n();
  const isRestricted = useSyncExternalStore(
    subscribe,
    isNativeBatteryRestricted,
    () => false,
  );
  if (!isRestricted) {
    return null;
  }
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--text-primary)]">
          {t("notifications.battery.title")}
        </p>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {t("notifications.battery.body")}
        </p>
      </div>
      <Button
        size="sm"
        variant="secondary"
        className="shrink-0 whitespace-nowrap"
        onClick={openNativeAppSettings}
      >
        {t("notifications.battery.open")}
      </Button>
    </div>
  );
}

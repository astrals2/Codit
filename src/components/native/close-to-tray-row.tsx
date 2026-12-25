"use client";

import { useState, useSyncExternalStore } from "react";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { isCloseToTrayEnabled, setCloseToTray } from "@/lib/desktop-background";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { useI18n } from "@/modules/i18n/i18n-provider";

const subscribe = () => () => undefined;

/** Só no desktop: o que o X da janela faz. */
export function CloseToTrayRow() {
  const { t } = useI18n();
  const isDesktop = useSyncExternalStore(
    subscribe,
    isTauriDesktop,
    () => false,
  );
  const [enabled, setEnabled] = useState(isCloseToTrayEnabled);
  if (!isDesktop) {
    return null;
  }
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--text-primary)]">
          {t("desktop.closeToTray.title")}
        </p>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {t("desktop.closeToTray.body")}
        </p>
      </div>
      <ToggleSwitch
        checked={enabled}
        label={t("desktop.closeToTray.title")}
        onChange={() => {
          setEnabled(!enabled);
          void setCloseToTray(!enabled).catch(() => undefined);
        }}
      />
    </div>
  );
}

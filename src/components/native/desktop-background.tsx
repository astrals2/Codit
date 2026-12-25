"use client";

import { useEffect } from "react";
import { startDesktopBackground } from "@/lib/desktop-background";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Desktop: fechar a janela guarda o Codit na bandeja, com aviso na primeira vez. */
export function DesktopBackground() {
  const { t } = useI18n();
  useEffect(() => {
    const listening = startDesktopBackground({
      notice: { title: t("desktop.tray.title"), body: t("desktop.tray.body") },
      menu: { open: t("desktop.tray.open"), quit: t("desktop.tray.quit") },
    }).catch(() => () => undefined);
    return () => void listening.then((stop) => stop());
  }, [t]);
  return null;
}

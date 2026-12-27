"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "@/modules/i18n/i18n-provider";

function subscribeOnlineStatus(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  window.addEventListener("online", onStoreChange);
  window.addEventListener("offline", onStoreChange);

  return () => {
    window.removeEventListener("online", onStoreChange);
    window.removeEventListener("offline", onStoreChange);
  };
}

function getOnlineSnapshot(): boolean {
  if (typeof navigator === "undefined") {
    return true;
  }
  return navigator.onLine;
}

function getServerOnlineSnapshot(): boolean {
  return true;
}

// Telas com altura fixa (chat) descontam a faixa para o rodapé não sair da viewport.
function publishBannerHeight(node: HTMLDivElement | null) {
  if (!node) {
    return;
  }

  const root = document.documentElement;
  const update = () =>
    root.style.setProperty("--codit-offline-banner-height", `${node.offsetHeight}px`);
  update();

  const observer =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
  observer?.observe(node);

  return () => {
    observer?.disconnect();
    root.style.removeProperty("--codit-offline-banner-height");
  };
}

export function OfflineBanner() {
  const { t } = useI18n();
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );

  if (isOnline) {
    return null;
  }

  return (
    <div
      ref={publishBannerHeight}
      role="status"
      aria-live="polite"
      className="border-b border-[var(--status-warning)]/40 bg-[var(--status-warning)]/15 py-2.5 pl-[calc(1rem+var(--codit-safe-left))] pr-[calc(1rem+var(--codit-safe-right))] text-center text-xs font-medium text-[var(--text-primary)] sm:text-sm"
    >
      {t("offlineBanner.youHaveNoInternetConnectionFeatures")}
    </div>
  );
}

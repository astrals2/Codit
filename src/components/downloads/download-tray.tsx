"use client";

import { isTauriDesktop } from "@/lib/desktop-updater";
import { formatChatFileSize } from "@/modules/messaging/messaging-schemas";
import {
  cancelDownload,
  dismissDownload,
  holdDownload,
  releaseDownload,
  revealDownload,
  useDownloads,
  type DownloadItem,
} from "@/modules/downloads/download-manager";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const ACTION =
  "inline-flex min-h-8 items-center rounded-md px-2 text-xs font-semibold text-[var(--accent-primary)] transition-colors hover:bg-[var(--bg-canvas)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]";

function describe(item: DownloadItem, desktop: boolean): string {
  switch (item.status) {
    case "downloading":
      if (item.received === 0) {
        return translateForScreen("downloadTray.starting");
      }
      return item.total
        ? translateForScreen("downloadTray.receivedOfTotal", { received: formatChatFileSize(item.received), total: formatChatFileSize(item.total) })
        : `${formatChatFileSize(item.received)} baixados`;
    case "saving":
      return translateForScreen("common.saving");
    case "done":
      return desktop ? translateForScreen("downloadTray.savedToDownloads") : translateForScreen("downloadTray.downloadFinished");
    case "cancelled":
      return translateForScreen("codeDuel.cancelled");
    case "error":
      return item.error ?? translateForScreen("lesson.case.failed");
  }
}

function StatusIcon({ status }: { status: DownloadItem["status"] }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (status === "done") {
    return (
      <svg {...common} className="text-[var(--status-success)]">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    );
  }
  if (status === "error") {
    return (
      <svg {...common} className="text-[var(--status-error)]">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4M12 16h.01" />
      </svg>
    );
  }
  return (
    <svg {...common} className="text-[var(--text-secondary)]">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}

function DownloadRow({ item, desktop }: { item: DownloadItem; desktop: boolean }) {
  const { t } = useI18n();
  const active = item.status === "downloading" || item.status === "saving";
  const percent =
    item.status === "downloading" && item.total
      ? Math.min(100, Math.round((item.received / item.total) * 100))
      : null;

  return (
    <li
      onPointerEnter={() => holdDownload(item.id)}
      onPointerLeave={() => releaseDownload(item.id)}
      onFocus={() => holdDownload(item.id)}
      onBlur={() => releaseDownload(item.id)}
      className="codit-rise rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-lg"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0">
          <StatusIcon status={item.status} />
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-sm font-semibold text-[var(--text-primary)]"
            title={item.fileName}
          >
            {item.fileName}
          </p>
          <p
            className={`text-xs tabular-nums ${
              item.status === "error"
                ? "text-[var(--status-error)]"
                : "text-[var(--text-muted)]"
            }`}
          >
            {describe(item, desktop)}
            {item.status === "done" && item.error ? ` · ${item.error}` : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => dismissDownload(item.id)}
          aria-label={active ? t("downloadTray.cancelAndCloseFilename", { fileName: item.fileName }) : t("downloadTray.closeFilename", { fileName: item.fileName })}
          className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>

      {active ? (
        <div
          role="progressbar"
          aria-label={t("downloadTray.progressOfFilename", { fileName: item.fileName })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--bg-canvas)]"
        >
          <div
            className={`h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-200 ${
              percent === null ? "codit-download-indeterminate w-1/3" : ""
            }`}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      ) : null}

      {item.status === "downloading" || (item.status === "done" && desktop && item.savedPath) ? (
        <div className="mt-1.5 flex justify-end">
          {item.status === "downloading" ? (
            <button type="button" onClick={() => cancelDownload(item.id)} className={ACTION}>
              {t("common.cancel")}
            </button>
          ) : (
            <button type="button" onClick={() => void revealDownload(item.id)} className={ACTION}>
              {t("downloadTray.showInFolder")}
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** Bandeja fixa com os downloads em andamento e recentes. */
export function DownloadTray() {
  const items = useDownloads();
  if (items.length === 0) {
    return null;
  }
  const desktop = isTauriDesktop();
  return (
    <section
      aria-label="Downloads"
      aria-live="polite"
      className="fixed bottom-[calc(4.75rem+var(--codit-safe-bottom,0px))] right-3 z-[85] w-[min(22rem,calc(100vw-1.5rem))] lg:bottom-4 lg:right-4"
    >
      <ul className="flex flex-col gap-2">
        {items.slice(-4).map((item) => (
          <DownloadRow key={item.id} item={item} desktop={desktop} />
        ))}
      </ul>
    </section>
  );
}

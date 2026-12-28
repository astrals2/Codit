"use client";

import Link from "next/link";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { ReloadButton } from "@/components/pwa/reload-button";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function OfflineContent() {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-9rem)] w-full max-w-lg flex-col items-center justify-center px-4 py-8 text-center">
      <div className="codit-panel w-full space-y-5 p-6 shadow-xs sm:p-8">
        <div className="flex justify-center">
          <OctopyBadge size={60} decorative={false} />
        </div>

        <div className="space-y-2">
          <span className="inline-block rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-primary-hover)]">
            {t("offlinePage.badge")}
          </span>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            {t("offlinePage.title")}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("offlinePage.body")}
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <ReloadButton />
          <Link
            href="/"
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-5 py-2.5 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
          >
            {t("notFound.home")}
          </Link>
        </div>
      </div>
    </main>
  );
}

"use client";

import { useI18n } from "@/modules/i18n/i18n-provider";

export function ReloadButton() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent-primary)]"
    >
      {t("offlinePage.retry")}
    </button>
  );
}

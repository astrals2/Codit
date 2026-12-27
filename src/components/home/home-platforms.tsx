"use client";

import { buttonClasses } from "@/components/ui/button";
import { formatDownloadSize, PUBLIC_RELEASE } from "@/lib/release-downloads";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface PlatformRow {
  name: string;
  requirement: TranslationKey;
  install: TranslationKey;
  download?: { label: TranslationKey; href: string; bytes: number };
}

const ROWS: readonly PlatformRow[] = [
  {
    name: "Web",
    requirement: "home.platforms.webRequirement",
    install: "home.platforms.webInstall",
  },
  {
    name: "Windows",
    requirement: "home.platforms.windowsRequirement",
    install: "home.platforms.windowsInstall",
    download: { label: "home.platforms.windowsDownload", ...PUBLIC_RELEASE.windows },
  },
  {
    name: "Android",
    requirement: "home.platforms.androidRequirement",
    install: "home.platforms.androidInstall",
    download: { label: "home.platforms.androidDownload", ...PUBLIC_RELEASE.android },
  },
];

export function HomePlatforms() {
  const { t, locale } = useI18n();
  return (
    <section aria-labelledby="home-platforms-title" className="space-y-4">
      <h2
        id="home-platforms-title"
        className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)] md:text-2xl"
      >
        {t("home.platforms.title")}
      </h2>
      <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
        {ROWS.map((row) => (
          <li
            key={row.name}
            className="grid gap-x-6 gap-y-3 py-5 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-center"
          >
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{row.name}</h3>
            <div className="space-y-0.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              <p className="text-[var(--text-primary)]">{t(row.requirement)}</p>
              <p className="max-w-[62ch]">{t(row.install)}</p>
            </div>
            {row.download ? (
              <a
                href={row.download.href}
                className={buttonClasses({ variant: "secondary", size: "lg", className: "justify-self-start" })}
              >
                {t(row.download.label)}
                <span className="font-normal text-[var(--text-secondary)]">
                  {formatDownloadSize(row.download.bytes, locale)}
                </span>
              </a>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-[var(--text-secondary)]">
        {t("home.platforms.version", { version: PUBLIC_RELEASE.version })}
      </p>
    </section>
  );
}

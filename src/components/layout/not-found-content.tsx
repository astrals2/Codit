"use client";

import Link from "next/link";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

const USEFUL_DESTINATIONS: ReadonlyArray<{ href: string; label: TranslationKey }> = [
  { href: "/trilhas", label: "notFound.tracks" },
  { href: "/comunidade", label: "notFound.community" },
  { href: "/certificado", label: "notFound.certificate" },
];

export function NotFoundContent() {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-9rem)] w-full max-w-lg flex-col items-center justify-center px-4 py-8 text-center">
      <div className="codit-panel w-full space-y-5 p-6 shadow-xs sm:p-8">
        <div className="flex justify-center">
          <OctopyBadge size={54} />
        </div>

        <div className="space-y-2">
          <p className="codit-num text-xs font-semibold text-[var(--accent-primary-hover)]">
            404
          </p>
          <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            {t("notFound.title")}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("notFound.body")}
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
        >
          {t("notFound.home")}
        </Link>

        <nav aria-label={t("notFound.nav")} className="border-t border-[var(--border-subtle)] pt-4">
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-1">
            {USEFUL_DESTINATIONS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline"
                >
                  {t(item.label)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </main>
  );
}

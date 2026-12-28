"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { HomeFlows } from "@/components/home/home-flows";
import { HomePlatforms } from "@/components/home/home-platforms";
import { HomeStudio } from "@/components/home/home-studio";
import { buttonClasses, ButtonLink } from "@/components/ui/button";
import { SkeletonList } from "@/components/ui/skeleton";
import { importWithRetry } from "@/lib/lazy-import";
import { AUTH_STORAGE_KEY } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";

// Visitante não baixa o painel de quem tem conta.
const HomeDashboard = dynamic(
  () =>
    importWithRetry(() => import("@/components/home/home-dashboard")).then(
      (module) => module.HomeDashboard,
    ),
  { ssr: false, loading: HomeDashboardSkeleton },
);

const subscribeNever = () => () => undefined;

function readHasStoredSession(): boolean {
  try {
    return window.localStorage.getItem(AUTH_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function HomeDashboardSkeleton() {
  const { t } = useI18n();
  return (
    <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
      <SkeletonList count={3} label={t("home.dashboard.loading")} />
    </main>
  );
}

export function HomeContent() {
  const { user, isLoading } = useAuth();
  // Quem já entrou neste aparelho não vê a página de visitante piscar.
  const hasStoredSession = useSyncExternalStore(subscribeNever, readHasStoredSession, () => false);

  if (user) return <HomeDashboard userId={user.id} />;
  if (isLoading && hasStoredSession) return <HomeDashboardSkeleton />;
  return <VisitorHome />;
}

function VisitorHome() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-4 pt-8 pb-6 sm:px-6 sm:pt-12">
      <main className="space-y-16 sm:space-y-20">
        <div className="space-y-8">
          <section aria-labelledby="hero-title" className="space-y-5">
            <h1
              id="hero-title"
              className="font-display max-w-[22ch] text-3xl leading-[1.08] font-semibold tracking-[-0.03em] text-balance text-[var(--text-primary)] sm:text-4xl md:text-5xl"
            >
              {t("home.hero.title")}
            </h1>
            <p className="max-w-[58ch] text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
              {t("home.hero.lead")}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <ButtonLink href="/demo" size="lg">
                {t("home.hero.try")}
              </ButtonLink>
              <a href="#estudio" className={buttonClasses({ variant: "secondary", size: "lg" })}>
                {t("home.hero.seeDemo")}
              </a>
            </div>
          </section>
          <HomeStudio />
        </div>
        <HomeFlows />
        <HomePlatforms />
      </main>

      <footer className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-5 text-sm text-[var(--text-secondary)] sm:flex-row sm:items-center sm:justify-between">
        <p>{t("home.footer.tagline")}</p>
        <nav aria-label={t("home.footer.label")}>
          <ul className="-mx-2 flex flex-wrap gap-x-2">
            {(
              [
                ["/certificado", t("home.footer.certificate")],
                ["/privacidade", t("home.footer.privacy")],
                ["/termos", t("home.footer.terms")],
              ] as const
            ).map(([href, label]) => (
              <li key={href}>
                <Link
                  href={href}
                  className="inline-flex min-h-11 items-center px-2 underline-offset-4 hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
                >
                  {label}
                </Link>
              </li>
            ))}
            <li>
              <a
                href="https://github.com/astrals2/Codit"
                className="inline-flex min-h-11 items-center px-2 underline-offset-4 hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)]"
              >
                GitHub
              </a>
            </li>
          </ul>
        </nav>
      </footer>
    </div>
  );
}

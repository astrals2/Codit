"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GuestDraftImportCard } from "@/components/demo/guest-draft-import-card";
import { HomeLearningProgressSlot } from "@/components/home/hero-workbench";
import { GoalPicker } from "@/components/onboarding/goal-picker";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { ButtonLink } from "@/components/ui/button";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { listRecentProjects, type RecentProject } from "@/modules/sandbox/recent-projects";

function RecentProjects({ userId }: { userId: string }) {
  const { t, locale } = useI18n();
  const [projects, setProjects] = useState<RecentProject[]>([]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return undefined;
    let cancelled = false;
    listRecentProjects(userId, client)
      .then((rows) => {
        if (!cancelled) setProjects(rows);
      })
      // Atalho opcional: a página de projetos mostra o erro e o "tentar de novo".
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (projects.length === 0) return null;
  const formatter = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  return (
    <section aria-labelledby="recent-projects-title" className="space-y-2">
      <h2 id="recent-projects-title" className="text-base font-semibold text-[var(--text-primary)]">
        {t("home.recent.title")}
      </h2>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {projects.map((project) => (
          <li key={project.id}>
            <Link
              href={`/projetos?projeto=${encodeURIComponent(project.id)}`}
              className="flex min-h-12 items-center gap-3 px-4 py-2 transition-colors hover:bg-[var(--bg-elevated)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <LanguageIcon language={project.primary_language} size={18} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--text-primary)]">
                {project.title}
              </span>
              <time
                dateTime={project.updated_at}
                className="codit-num shrink-0 text-sm text-[var(--text-secondary)]"
              >
                {formatter.format(new Date(project.updated_at))}
              </time>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Página inicial de quem tem conta: onde parou, o que fazer hoje e projetos recentes. */
export function HomeDashboard({ userId }: { userId: string }) {
  const { t } = useI18n();
  const { profile } = useAuth();
  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || profile?.username;
  return (
    <main className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
          {firstName ? t("home.dashboard.hello", { name: firstName }) : t("home.dashboard.title")}
        </h1>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href="/projetos" variant="secondary" size="lg">
            {t("home.dashboard.projects")}
          </ButtonLink>
          <ButtonLink href="/trilhas" variant="secondary" size="lg">
            {t("home.hero.browseTracks")}
          </ButtonLink>
        </div>
      </header>
      <GuestDraftImportCard />
      <GoalPicker key={userId} userId={userId} />
      <HomeLearningProgressSlot />
      <RecentProjects userId={userId} />
    </main>
  );
}

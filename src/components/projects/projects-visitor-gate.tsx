"use client";

import { LanguageIcon } from "@/components/sandbox/language-icon";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { ButtonLink } from "@/components/ui/button";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getLanguageMeta } from "@/modules/sandbox/language-catalog";

/** `/projetos` sem conta: diz o que há no estúdio e leva para a demonstração. */
export function ProjectsVisitorGate({
  isConfigured,
  languages,
}: {
  isConfigured: boolean;
  languages: readonly SandboxLanguage[];
}) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-[calc(100dvh-5rem)] w-full max-w-2xl flex-col items-center justify-center px-4 py-10 text-center">
      <div className="w-full space-y-6 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
        <div className="flex justify-center">
          <OctopyBadge size={56} variant="coding" decorative={false} className="rounded-md" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-balance text-[var(--text-primary)] md:text-2xl">
            {t("projects.gate.title")}
          </h1>
          <p className="mx-auto max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
            {t(isConfigured ? "projects.gate.detail" : "projects.gate.notConfigured")}
          </p>
        </div>
        <ul
          aria-label={t("projects.gate.languages")}
          className="flex flex-wrap items-center justify-center gap-2"
        >
          {languages.map((language) => (
            <li
              key={language}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
            >
              <LanguageIcon language={language} size={14} />
              {getLanguageMeta(language).shortLabel}
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <ButtonLink href="/demo" size="lg">
            {t("projects.gate.demo")}
          </ButtonLink>
          <ButtonLink href="/auth?mode=signup&next=/projetos" variant="secondary" size="lg">
            {t("projects.gate.signup")}
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}

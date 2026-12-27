"use client";

import { readScreenLocale } from "@/modules/i18n/i18n-service";
import { ProfileIcon } from "@/components/profile/profile-identity";
import type { FeaturedRepo } from "@/modules/github/github-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

function formatRelativeMonth(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(readScreenLocale(), { month: "short", year: "numeric" }).format(
    date,
  );
}

/** Repositórios do GitHub escolhidos pelo aluno, retrato tirado pelo servidor. */
export function FeaturedRepos({ repos }: { repos: readonly FeaturedRepo[] }) {
  const { t } = useI18n();
  if (repos.length === 0) return null;

  return (
    <section aria-labelledby="featured-repos-heading" className="space-y-3">
      <h2
        id="featured-repos-heading"
        className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
      >
        {t("professionalProfile.featuredRepositories")}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {repos.map((repo) => {
          const [owner, name] = repo.full_name.split("/");
          const updated = formatRelativeMonth(repo.pushed_at);
          return (
            <li
              key={repo.full_name}
              className="group relative flex min-w-0 flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors focus-within:border-[var(--profile-accent,var(--accent-primary))] hover:border-[var(--border-strong)]"
            >
              <a
                href={repo.html_url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 font-mono text-sm text-[var(--text-primary)] after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none"
              >
                <span className="text-[var(--text-muted)]">{owner}/</span>
                <span className="font-semibold underline-offset-4 group-hover:underline">
                  {name}
                </span>
              </a>
              {repo.description ? (
                <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {repo.description}
                </p>
              ) : null}
              {repo.topics.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5" aria-label={t("featuredRepos.topics")}>
                  {repo.topics.map((topic) => (
                    <li
                      key={topic}
                      className="rounded-full bg-[var(--profile-accent-soft,var(--accent-soft))] px-2 py-0.5 text-[11px] text-[var(--text-primary)]"
                    >
                      {topic}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {repo.language ? <span>{repo.language}</span> : null}
                {repo.stars > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <ProfileIcon name="star" size={12} />
                    <span className="sr-only">{t("featuredRepos.stars")}</span>
                    {repo.stars}
                  </span>
                ) : null}
                {updated ? <span>{t("publicProfile.updatedOn")} {updated}</span> : null}
                {repo.homepage ? (
                  <a
                    href={repo.homepage}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="relative z-10 inline-flex items-center gap-1 text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
                  >
                    <ProfileIcon name="link" size={12} />
                    {t("nav.route.demo")}
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Selo exibido ao lado do título profissional. */
export function OpenToWorkBadge() {
  const { t } = useI18n();
  return (
    <span className="inline-flex min-h-6 items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--status-success)_45%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_12%,transparent)] px-2.5 text-[11px] font-medium text-[var(--text-primary)]">
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full bg-[var(--status-success)]"
      />
      {t("professionalProfile.openToOpportunities")}
    </span>
  );
}

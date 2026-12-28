"use client";

import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { useSeasonProgress } from "@/components/today/use-season-progress";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { ADVENT_SEASON, seasonDayHref, type SeasonDayState } from "@/modules/learning/advent";
import { getLessonLanguageMeta } from "@/modules/learning/lesson-language-meta";

function DoorIcon({ kind }: { kind: "lock" | "check" }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "lock" ? (
        <>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </>
      ) : (
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      )}
    </svg>
  );
}

function AdventDoor({ state }: { state: SeasonDayState }) {
  const { t } = useI18n();
  const { day, challenge } = state;
  const language = getLessonLanguageMeta(challenge.language);
  const base =
    "relative flex aspect-square min-h-11 flex-col justify-between rounded-md border p-2 text-left transition-colors";

  if (!state.unlocked) {
    return (
      <div
        aria-label={t("today.advent.dayLocked", { day })}
        role="img"
        className={`${base} border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]`}
      >
        <span className="font-mono text-sm tabular-nums">{day}</span>
        <span className="self-end">
          <DoorIcon kind="lock" />
        </span>
      </div>
    );
  }

  const tone = state.completed
    ? "border-[var(--status-success)]/50 bg-[var(--status-success)]/10 text-[var(--text-primary)]"
    : state.today
      ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
      : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]";

  return (
    <Link
      href={seasonDayHref(challenge)}
      aria-current={state.today ? "date" : undefined}
      className={`${base} ${tone} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]`}
    >
      <span className="sr-only">
        {state.completed
          ? t("today.advent.dayDone", { day, title: challenge.title })
          : t("today.advent.dayOpen", { day, title: challenge.title, language: language.label })}
      </span>
      <span aria-hidden="true" className="font-mono text-sm font-semibold tabular-nums">{day}</span>
      <span className="flex items-end justify-between gap-1">
        <span aria-hidden="true" className="font-mono text-[11px] text-[var(--text-secondary)]">
          {language.short}
        </span>
        {state.completed ? (
          <span className="text-[var(--status-success)]">
            <DoorIcon kind="check" />
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Grade do Advento: 24 casas, destaque do dia, progresso e convite para visitantes. */
export function AdventCalendar() {
  const { user, isLoading } = useAuth();
  const { t } = useI18n();
  const userId = user?.id ?? null;
  const { progress, ready } = useSeasonProgress(ADVENT_SEASON, userId);
  const todayState = progress.days.find((item) => item.today) ?? null;
  const percent = progress.total ? Math.round((progress.completed / progress.total) * 100) : 0;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-3">
        <h1 className="font-display text-3xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-4xl">
          {t("today.advent.title")}
        </h1>
        <p className="max-w-[62ch] text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {t("today.advent.lead")}
        </p>
      </header>

      {userId ? (
        <div className="space-y-1.5">
          <p className="font-mono text-xs text-[var(--text-secondary)]">
            {t("today.advent.progress", { done: progress.completed, total: progress.total })}
          </p>
          <div
            role="progressbar"
            aria-label={t("today.advent.progressAria")}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.completed}
            className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-[var(--bg-elevated)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      ) : null}

      {todayState ? (
        <section
          aria-labelledby="advent-today-title"
          className="flex flex-col gap-4 rounded-lg border border-[var(--accent-primary)]/50 bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <div className="min-w-0 space-y-1">
            <h2
              id="advent-today-title"
              className="font-display text-lg font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
            >
              {t("today.advent.todayTitle", { day: todayState.day })}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {todayState.challenge.title}
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {" · "}
                {getLessonLanguageMeta(todayState.challenge.language).label}
              </span>
            </p>
          </div>
          <Link href={seasonDayHref(todayState.challenge)} className={buttonClasses({ size: "lg" })}>
            {t("today.advent.open")}
          </Link>
        </section>
      ) : !ready ? null : (
        <p className="max-w-[62ch] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          {progress.unlocked === progress.total
            ? t("today.advent.afterDays")
            : t("today.advent.offSeason")}
        </p>
      )}

      <ol
        aria-label={t("today.advent.gridLabel")}
        className="grid grid-cols-4 gap-2 sm:grid-cols-6 sm:gap-3"
      >
        {progress.days.map((state) => (
          <li key={state.day}>
            <AdventDoor state={state} />
          </li>
        ))}
      </ol>

      {!isLoading && !userId ? (
        <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--text-secondary)]">{t("today.advent.guest")}</p>
          <Link
            href={`/auth?mode=login&next=${encodeURIComponent("/advento")}`}
            className={buttonClasses({ variant: "secondary" })}
          >
            {t("today.advent.login")}
          </Link>
        </div>
      ) : null}
    </main>
  );
}

"use client";

import { readScreenLocale } from "@/modules/i18n/i18n-service";
import Link from "next/link";
import { useEffect } from "react";
import { DailyGoalRing } from "@/components/today/daily-goal-ring";
import { StudyingFriends } from "@/components/today/studying-friends";
import { useDailyGoalSnapshot } from "@/components/today/use-daily-goal";
import { useMinuteClock } from "@/components/today/use-minute-clock";
import { celebrate } from "@/lib/feedback/celebrate";
import { uiFeedback } from "@/lib/feedback/ui-feedback";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  ADVENT_SEASON,
  isSeasonCardVisible,
  seasonDayHref,
} from "@/modules/learning/advent";
import { useSeasonProgress } from "@/components/today/use-season-progress";

const REVIEW_HREF = "/trilhas?aba=praticar&revisao=1";

function WeekStrip({ week, locale }: { week: { date: string; weekday: number; studied: boolean; today: boolean }[]; locale: string }) {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: "long" });
  return (
    <ul className="flex gap-1.5" aria-hidden="false">
      {week.map((day) => {
        const [y = 0, m = 1, d = 1] = day.date.split("-").map(Number);
        const name = formatter.format(new Date(y, m - 1, d));
        const tone = day.studied
          ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]"
          : day.today
            ? "border-dashed border-[var(--accent-primary)] bg-transparent"
            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]";
        return (
          <li key={day.date} className="flex flex-col items-center gap-1">
            <span
              role="img"
              aria-label={`${name}${day.studied ? " ✓" : ""}`}
              className={`h-6 w-6 rounded-[5px] border ${tone}`}
            />
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {name.slice(0, 1)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function AdventCard({ userId }: { userId: string }) {
  const { t } = useI18n();
  const now = useMinuteClock();
  const { progress } = useSeasonProgress(ADVENT_SEASON, userId);
  if (!now || !isSeasonCardVisible(ADVENT_SEASON, now)) {
    return null;
  }
  const today = progress.days.find((item) => item.today) ?? null;
  return (
    <Link
      href={today ? seasonDayHref(today.challenge) : "/advento"}
      className="flex min-h-11 flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
    >
      <span className="font-display text-base font-semibold text-[var(--text-primary)]">
        {t("today.advent.cardTitle")}
      </span>
      <span className="text-sm text-[var(--text-secondary)]">
        {today
          ? t("today.advent.cardDay", { day: today.day, title: today.challenge.title })
          : t("today.advent.progress", { done: progress.completed, total: progress.total })}
      </span>
      <span className="text-sm font-medium text-[var(--accent-primary)]">{t("today.advent.cardLink")}</span>
    </Link>
  );
}

/** Painel "Hoje" do início logado: meta, semana, revisão, amigos e Advento. */
export function TodayPanel() {
  const { user } = useAuth();
  const { t, locale } = useI18n();
  const { snapshot, justReached } = useDailyGoalSnapshot();

  useEffect(() => {
    if (justReached) {
      uiFeedback("levelUp");
      celebrate();
    }
  }, [justReached]);

  if (!user) {
    return null;
  }

  // A sequência vira à meia-noite de Brasília: em outro fuso, mostra a hora local.
  const streakClosing = snapshot
    ? new Date(snapshot.streakClosesAt).toLocaleTimeString(readScreenLocale(), { hour: "2-digit", minute: "2-digit" })
    : "";
  const state = !snapshot ? "loading" : snapshot.reached ? "reached" : snapshot.done > 0 ? "partial" : "empty";
  const headline =
    state === "reached"
      ? t("today.panel.reached")
      : state === "partial"
        ? t("today.panel.partial", { remaining: snapshot?.remaining ?? 0 })
        : t("today.panel.empty");

  return (
    <section aria-labelledby="today-panel-title" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center sm:p-5">
          {snapshot ? <DailyGoalRing snapshot={snapshot} /> : <span className="h-24 w-24 shrink-0" />}
          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <h2
                id="today-panel-title"
                className="font-display text-lg font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
              >
                {t("today.panel.title")}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">{state === "loading" ? "" : headline}</p>
              {snapshot?.streakAtRisk ? (
                <p className="text-sm font-medium text-[var(--accent-primary)]">
                  {streakClosing === "00:00"
                    ? t("today.panel.streakCloses")
                    : t("today.panel.streakClosesAt", { time: streakClosing })}
                </p>
              ) : null}
            </div>
            {snapshot ? <WeekStrip week={snapshot.week} locale={locale} /> : null}
          </div>
        </div>

        <div className="grid content-start gap-4">
          <Link
            href={REVIEW_HREF}
            className="flex min-h-11 flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
          >
            <span className="font-display text-base font-semibold text-[var(--text-primary)]">
              {t("today.review.title")}
            </span>
            <span className="text-sm text-[var(--text-secondary)]">{t("today.review.hint")}</span>
          </Link>
          <AdventCard userId={user.id} />
        </div>
      </div>
      <StudyingFriends userId={user.id} />
    </section>
  );
}

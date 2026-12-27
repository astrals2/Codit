"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { FirstStepsCard } from "@/components/onboarding/first-steps-card";
import { TodayPanel } from "@/components/today/today-panel";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { getSupabaseClient } from "@/lib/supabase/client";
import { TintedCode } from "@/components/home/tinted-code";
import { useAuth } from "@/modules/auth/auth-provider";
import type { DemoExampleId } from "@/modules/demo/demo-examples";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { AppLocale } from "@/modules/i18n/locale-catalog";
import {
  getContinueLearningLesson,
  type ContinueLearningTarget,
} from "@/modules/learning/learning-service";

interface HeroChallengeOption {
  value: string;
  correct: boolean;
  feedback: TranslationKey;
}

interface HeroChallengeItem {
  id: string;
  languageLabel: string;
  fileName: string;
  code: string;
  /** Exemplo parecido da demonstração, para mexer e rodar de verdade. */
  demoExample: DemoExampleId;
  options: ReadonlyArray<HeroChallengeOption>;
}

// Desafios "qual é a saída?" que rodam sem sandbox: a resposta já é conhecida,
// e o Octopy responde com uma pergunta em vez de entregar a solução.
// O código também muda de idioma: nomes de variáveis fazem parte do texto.
const HERO_CHALLENGES: Record<AppLocale, ReadonlyArray<HeroChallengeItem>> = {
  "pt-BR": [
    {
      id: "media",
      demoExample: "javascript",
      languageLabel: "JavaScript",
      fileName: "media.js",
      code: `const notas = [7, 9, 8];
let soma = 0;

for (const nota of notas) {
  soma += nota;
}

console.log(soma / notas.length);`,
      options: [
        { value: "24", correct: false, feedback: "home.challenge.average.wrongSum" },
        { value: "8", correct: true, feedback: "home.challenge.average.correct" },
        { value: "7", correct: false, feedback: "home.challenge.average.wrongFirst" },
      ],
    },
    {
      id: "lista",
      demoExample: "python",
      languageLabel: "Python",
      fileName: "lista.py",
      code: `nomes = ["Ana", "Bia", "Caio"]
nomes.append("Duda")

print(len(nomes))`,
      options: [
        { value: "3", correct: false, feedback: "home.challenge.list.wrongStart" },
        { value: "Duda", correct: false, feedback: "home.challenge.list.wrongName" },
        { value: "4", correct: true, feedback: "home.challenge.list.correct" },
      ],
    },
  ],
  en: [
    {
      id: "media",
      demoExample: "javascript",
      languageLabel: "JavaScript",
      fileName: "average.js",
      code: `const grades = [7, 9, 8];
let sum = 0;

for (const grade of grades) {
  sum += grade;
}

console.log(sum / grades.length);`,
      options: [
        { value: "24", correct: false, feedback: "home.challenge.average.wrongSum" },
        { value: "8", correct: true, feedback: "home.challenge.average.correct" },
        { value: "7", correct: false, feedback: "home.challenge.average.wrongFirst" },
      ],
    },
    {
      id: "lista",
      demoExample: "python",
      languageLabel: "Python",
      fileName: "names.py",
      code: `names = ["Ana", "Bia", "Caio"]
names.append("Duda")

print(len(names))`,
      options: [
        { value: "3", correct: false, feedback: "home.challenge.list.wrongStart" },
        { value: "Duda", correct: false, feedback: "home.challenge.list.wrongName" },
        { value: "4", correct: true, feedback: "home.challenge.list.correct" },
      ],
    },
  ],
};

const FOLLOW_UP =
  "inline-flex min-h-11 items-center text-sm font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]";

export function HeroChallenge() {
  const { locale, t } = useI18n();
  const [challengeIndex, setChallengeIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const headingId = useId();
  const challenges = HERO_CHALLENGES[locale] ?? HERO_CHALLENGES["pt-BR"];
  const challenge = challenges[challengeIndex] ?? challenges[0]!;
  const pickedOption = challenge.options.find((option) => option.value === picked) ?? null;
  const solved = pickedOption?.correct === true;

  function nextChallenge() {
    setChallengeIndex((current) => (current + 1) % challenges.length);
    setPicked(null);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex min-h-10 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2">
        <h3 id={headingId} className="text-sm font-semibold text-[var(--text-primary)]">
          {t("home.challenge.title")}
        </h3>
        <span className="shrink-0 text-xs text-[var(--text-secondary)]">
          {challenge.languageLabel}
        </span>
      </div>

      <div className="codit-code-surface bg-[var(--bg-code)] px-4 py-3.5 text-[var(--text-primary)]">
        <p className="mb-2 font-mono text-[11px] text-[var(--text-muted)]">{challenge.fileName}</p>
        <pre className="overflow-x-auto font-mono text-xs leading-relaxed sm:text-[13px]">
          <code>
            <TintedCode code={challenge.code} path={challenge.fileName} />
          </code>
        </pre>
      </div>

      <div className="space-y-3 border-t border-[var(--border-subtle)] px-4 py-3.5">
        <div role="group" aria-label={t("home.challenge.choose")} className="grid grid-cols-3 gap-2">
          {challenge.options.map((option) => {
            const isPicked = picked === option.value;
            const tone = !isPicked
              ? "border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-elevated)]"
              : option.correct
                ? "border-[var(--status-success)] bg-[var(--status-success)]/10 text-[var(--text-primary)]"
                : "border-[var(--status-error)] bg-[var(--status-error)]/10 text-[var(--text-primary)]";
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isPicked}
                disabled={solved && !isPicked}
                onClick={() => setPicked(option.value)}
                className={`min-h-11 rounded-md border px-3 py-2 font-mono text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:opacity-50 ${tone}`}
              >
                {option.value}
              </button>
            );
          })}
        </div>

        <div
          aria-live="polite"
          className="flex min-h-[3.25rem] items-start gap-3 border-l-2 border-l-[var(--octopy-accent)] pl-3"
        >
          <OctopyBadge size={28} variant="coding" className="mt-0.5 shrink-0 rounded-md" />
          <div className="min-w-0 space-y-1 text-xs leading-relaxed sm:text-sm">
            <p className="font-medium text-[var(--octopy-accent-text)]">Octopy</p>
            <p className="text-[var(--text-secondary)]">
              {pickedOption
                ? t(pickedOption.feedback)
                : t("home.challenge.intro")}
            </p>
            {solved ? (
              <div className="flex flex-wrap gap-x-5">
                <Link href={`/demo?exemplo=${challenge.demoExample}`} className={FOLLOW_UP}>
                  {t("home.challenge.run")}
                </Link>
                <button type="button" onClick={nextChallenge} className={FOLLOW_UP}>
                  {t("home.challenge.next")}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export function ContinueLearningCard({
  target,
}: {
  target: ContinueLearningTarget;
}) {
  const { t } = useI18n();
  const lessonHref = `/trilhas/licao?slug=${encodeURIComponent(target.lesson.slug)}`;
  const isResuming = target.status === "in_progress" || target.completedInTrack > 0;
  const statusLabel =
    target.status === "in_progress" ? t("learning.inProgressBadge") : t("learning.nextLesson");
  const headingPrefix = isResuming ? t("learning.continueTitle") : t("learning.startHere");
  const ctaLabel = isResuming ? t("learning.continueAction") : t("onboarding.lesson.ctaStart");

  return (
    <section
      aria-labelledby="continue-learning-title"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
              {statusLabel}
            </span>
            <span className="text-[var(--text-secondary)]">
              {target.track.title} · +{target.lesson.xp_reward} XP
            </span>
          </div>

          <h2
            id="continue-learning-title"
            className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-lg"
          >
            {headingPrefix}: {target.lesson.title}
          </h2>
          <p className="max-w-[64ch] text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
            {target.lesson.summary}
          </p>
        </div>

        <Link
          href={lessonHref}
          className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] sm:text-sm"
        >
          {ctaLabel}
        </Link>
      </div>

      <div className="space-y-1.5 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 px-4 py-3 sm:px-5">
        <div className="flex items-center justify-between gap-2 font-mono text-xs">
          <span className="text-[var(--text-secondary)]">
            {t("home.progress.label")}
          </span>
          <span className="font-medium text-[var(--text-primary)]">
            {target.completedInTrack}/{target.totalInTrack} ({target.percentComplete}%)
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={target.percentComplete}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("home.progress.aria", { track: target.track.title })}
          className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
        >
          <div
            className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-200"
            style={{ width: `${target.percentComplete}%` }}
          />
        </div>
      </div>
    </section>
  );
}

export function HomeLearningProgressSlot() {
  const { user, profile, refreshProfile, isLoading: isAuthLoading, isConfigured } = useAuth();
  const [target, setTarget] = useState<ContinueLearningTarget | null>(null);
  const [resolvedUserId, setResolvedUserId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { t } = useI18n();

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!isConfigured || isAuthLoading || !userId) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let cancelled = false;
    void getContinueLearningLesson(userId, client)
      .then((found) => {
        if (!cancelled) {
          setTarget(found);
          setResolvedUserId(userId);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthLoading, isConfigured, userId, attempt]);

  if (!userId) {
    return null;
  }

  if (failed) {
    return (
      <EmptyStateCard
        title={t("home.progress.loadFailed")}
        description={t("home.progress.loadFailedDetail")}
        action={{
          label: t("common.retry"),
          onClick: () => {
            setFailed(false);
            setAttempt((n) => n + 1);
            if (!profile) void refreshProfile();
          },
        }}
      />
    );
  }

  const nextLessonHref =
    resolvedUserId === userId && target
      ? `/trilhas/licao?slug=${encodeURIComponent(target.lesson.slug)}`
      : undefined;

  return (
    <div className="space-y-4">
      <FirstStepsCard
        completedLessonsCount={
          resolvedUserId === userId && target ? target.completedInTrack : 0
        }
        nextLessonHref={nextLessonHref}
      />
      {resolvedUserId === userId && target ? (
        <ContinueLearningCard target={target} />
      ) : null}
      <TodayPanel />
    </div>
  );
}

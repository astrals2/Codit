"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { ExamQuestionCard, ExamQuestionMap } from "@/components/learning/track-exam-question";
import { TrackExamResult } from "@/components/learning/track-exam-result";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { SkeletonList } from "@/components/ui/skeleton";
import { celebrate } from "@/lib/feedback/celebrate";
import { uiFeedback } from "@/lib/feedback/ui-feedback";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  GetTrackExamRpcResult,
  SubmitTrackExamRpcResult,
  TrackRow,
} from "@/lib/supabase/database.types";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getLessonLanguageMeta } from "@/modules/learning/lesson-language-meta";
import {
  getTrackExam,
  getTrackPlacement,
  secondsUntilRetry,
  submitTrackExam,
  submitTrackPlacement,
} from "@/modules/learning/track-exam-service";

type ExamTrack = Pick<TrackRow, "id" | "slug" | "title" | "language">;

interface LoadedExam {
  slug: string;
  track: ExamTrack | null;
  exam: GetTrackExamRpcResult | null;
  error: string | null;
}

function trackHref(slug: string): string {
  return `/trilhas?trilha=${encodeURIComponent(slug)}`;
}

function useCountdown(retryAfter: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  const seconds = secondsUntilRetry(retryAfter, now);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [seconds]);
  return seconds;
}

/**
 * Mini prova do fim da trilha (`/trilhas/prova?trilha=<slug>`) ou, com
 * `&nivelamento=1`, a mesma prova antes das lições, só para abrir níveis.
 */
export function TrackExam() {
  const searchParams = useSearchParams();
  const slug = searchParams.get("trilha")?.trim() ?? "";
  const placement = searchParams.get("nivelamento") === "1";
  const { user, isLoading: isAuthLoading } = useAuth();
  const { t } = useI18n();
  const userId = user?.id ?? null;

  const [loaded, setLoaded] = useState<LoadedExam | null>(null);
  const [mode, setMode] = useState<"intro" | "quiz">("intro");
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitTrackExamRpcResult | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!slug || isAuthLoading || !userId) return;
    let cancelled = false;
    async function load() {
      const client = getSupabaseClient();
      if (!client) return;
      try {
        const { data: track } = await client
          .from("tracks")
          .select("id, slug, title, language")
          .eq("slug", slug)
          .eq("is_published", true)
          .maybeSingle();
        if (!track) {
          if (!cancelled) setLoaded({ slug, track: null, exam: null, error: null });
          return;
        }
        const exam = await (placement ? getTrackPlacement : getTrackExam)(track.id, client);
        if (!cancelled) {
          setLoaded({ slug, track: track as ExamTrack, exam, error: null });
          setAnswers(exam.questions.map(() => null));
        }
      } catch (error) {
        if (!cancelled) {
          setLoaded({
            slug,
            track: null,
            exam: null,
            error: error instanceof Error ? error.message : t("exam.loadError"),
          });
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, placement, userId, isAuthLoading, t]);

  const retryAfter = result?.retry_after ?? loaded?.exam?.retry_after ?? null;
  const cooldown = useCountdown(retryAfter);

  useEffect(() => {
    headingRef.current?.focus();
  }, [mode, result]);

  if (!slug) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("exam.noneTitle")}
          description={t("exam.noneDetail")}
          action={{ label: t("lesson.seeTracks"), href: "/trilhas" }}
        />
      </main>
    );
  }

  if (!isAuthLoading && !userId) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t(placement ? "placement.signInTitle" : "exam.signInTitle")}
          description={t("exam.signInDetail")}
          action={{ label: t("exam.signIn"), href: "/auth" }}
          secondaryAction={{ label: t("exam.backToTrack"), href: trackHref(slug) }}
        />
      </main>
    );
  }

  if (!loaded || loaded.slug !== slug) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <SkeletonList count={3} label={t("exam.loading")} />
      </main>
    );
  }

  const { track, exam } = loaded;
  if (loaded.error || !track || !exam) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("exam.notFoundTitle")}
          description={loaded.error ?? t("exam.notFoundDetail")}
          action={{ label: t("lesson.seeTracks"), href: "/trilhas" }}
        />
      </main>
    );
  }

  if (!exam.is_unlocked) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("lesson.locked.title")}
          description={t(placement ? "placement.previousFirst" : "exam.lockedDetail")}
          action={{ label: t("exam.backToTrack"), href: trackHref(track.slug) }}
        />
      </main>
    );
  }

  if (exam.question_count === 0) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("exam.notFoundTitle")}
          description={t("exam.emptyDetail")}
          action={{ label: t("exam.backToTrack"), href: trackHref(track.slug) }}
        />
      </main>
    );
  }

  if (placement && exam.passed) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("placement.alreadyTitle")}
          description={t("placement.alreadyDetail", {
            score: exam.best_score ?? exam.pass_score,
            total: exam.question_count,
          })}
          action={{ label: t("lesson.seeTracks"), href: "/trilhas" }}
        />
      </main>
    );
  }

  if (!placement && exam.lessons_completed < exam.lessons_total) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("exam.lessonsPendingTitle")}
          description={t("exam.lessonsPendingDetail", {
            done: exam.lessons_completed,
            total: exam.lessons_total,
          })}
          action={{ label: t("exam.backToTrack"), href: trackHref(track.slug) }}
        />
      </main>
    );
  }

  const language = getLessonLanguageMeta(track.language);
  const questions = exam.questions;
  const answeredCount = answers.filter((value) => value !== null).length;
  const allAnswered = answeredCount === questions.length;

  async function handleSubmit() {
    if (!track || !allAnswered || submitting || cooldown > 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await (placement ? submitTrackPlacement : submitTrackExam)(
        track.id,
        answers.map((value) => value ?? -1),
      );
      setResult(response);
      uiFeedback(response.passed ? "levelUp" : "error");
      if (response.passed) celebrate();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t("exam.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  function restart() {
    setResult(null);
    setSubmitError(null);
    setAnswers(questions.map(() => null));
    setCurrent(0);
    setMode("quiz");
  }

  const header = (
    <div className="space-y-1 border-b border-[var(--border-subtle)] pb-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
        <Link href={trackHref(track.slug)} className="font-medium text-[var(--accent-primary)] hover:underline">
          {track.title}
        </Link>
        <span aria-hidden="true">/</span>
        <span>{t(placement ? "placement.title" : "exam.title")}</span>
      </div>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] outline-none md:text-2xl"
      >
        {result
          ? result.passed
            ? t(placement ? "placement.passedTitle" : "exam.passedTitle")
            : t("exam.failedTitle")
          : mode === "intro"
            ? t(placement ? "placement.introTitle" : "exam.introTitle", { track: track.title })
            : t("exam.questionOf", { n: current + 1, total: questions.length })}
      </h1>
    </div>
  );

  // Resultado da tentativa
  if (result) {
    return (
      <TrackExamResult
        header={header}
        result={result}
        questions={questions}
        track={track}
        cooldown={cooldown}
        restart={restart}
        placement={placement}
      />
    );
  }

  // Introdução: regras curtas antes de começar
  if (mode === "intro") {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7">
        {header}
        <section className="flex items-start gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
          <OctopyBadge size={48} variant="coding" className="shrink-0 rounded-lg" />
          <div className="min-w-0 space-y-3">
            <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
              {t(placement ? "placement.introDetail" : "exam.introDetail", {
                count: exam.question_count,
                pass: exam.pass_score,
                language: language.label,
              })}
            </p>
            {exam.passed ? (
              <p className="codit-num text-sm font-medium text-[var(--status-success)]">
                {t("exam.alreadyPassed", { score: exam.best_score ?? exam.pass_score, total: exam.question_count })}
              </p>
            ) : exam.best_score !== null ? (
              <p className="codit-num text-sm text-[var(--text-secondary)]">
                {t("exam.bestScore", { score: exam.best_score, total: exam.question_count })}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMode("quiz")}
                disabled={cooldown > 0}
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cooldown > 0
                  ? t("exam.retryIn", { seconds: cooldown })
                  : exam.passed
                    ? t("exam.practiceAgain")
                    : t("exam.begin")}
              </button>
              <Link
                href={trackHref(track.slug)}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                {t("exam.backToTrack")}
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  // Questões, uma por vez
  const question = questions[current];
  if (!question) return null;
  const chosen = answers[current] ?? null;
  const isLast = current === questions.length - 1;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7">
      {header}

      <ExamQuestionMap questions={questions} answers={answers} current={current} setCurrent={setCurrent} />

      <ExamQuestionCard
        key={question.position}
        question={question}
        chosen={chosen}
        onChoose={(index) =>
          setAnswers((currentAnswers) =>
            currentAnswers.map((value, answerIndex) => (answerIndex === current ? index : value)),
          )
        }
      />

      {submitError ? (
        <p role="alert" className="text-sm text-[var(--status-error)]">
          {submitError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCurrent((index) => Math.max(0, index - 1))}
          disabled={current === 0}
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-40"
        >
          {t("exam.previous")}
        </button>
        {isLast ? (
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!allAnswered || submitting || cooldown > 0}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? t("exam.submitting")
              : cooldown > 0
                ? t("exam.retryIn", { seconds: cooldown })
                : t("exam.submit")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCurrent((index) => Math.min(questions.length - 1, index + 1))}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            {t("exam.next")}
          </button>
        )}
        <p className="codit-num ml-auto text-xs text-[var(--text-muted)]">
          {isLast && !allAnswered
            ? t("exam.answerAll", { done: answeredCount, total: questions.length })
            : t("exam.answered", { done: answeredCount, total: questions.length })}
        </p>
      </div>
    </main>
  );
}

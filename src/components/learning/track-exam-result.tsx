"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import type {
  SubmitTrackExamRpcResult,
  TrackExamQuestionPublic,
} from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";

function trackHref(slug: string): string {
  return `/trilhas?trilha=${encodeURIComponent(slug)}`;
}

/** Resultado da mini prova: nota, trilhas liberadas e revisão das respostas. */
export function TrackExamResult({
  header,
  result,
  questions,
  track,
  cooldown,
  restart,
  placement = false,
}: {
  header: ReactNode;
  result: SubmitTrackExamRpcResult;
  questions: readonly TrackExamQuestionPublic[];
  track: { slug: string };
  cooldown: number;
  restart: () => void;
  placement?: boolean;
}) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-7">
      {header}
      <section
        aria-live="polite"
        className={`flex items-start gap-4 rounded-lg border p-4 sm:p-5 ${
          result.passed
            ? "border-[var(--status-success)] bg-[color-mix(in_srgb,var(--status-success)_8%,var(--bg-surface))]"
            : "border-[var(--border-strong)] bg-[var(--bg-surface)]"
        }`}
      >
        <OctopyBadge size={48} variant={result.passed ? "happy" : "coding"} className="shrink-0 rounded-lg" />
        <div className="min-w-0 space-y-1.5">
          <p className="codit-num font-display text-lg font-semibold text-[var(--text-primary)]">
            {t("exam.score", { score: result.score, total: result.total })}
          </p>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {result.passed
              ? t(placement ? "placement.passedDetail" : "exam.passedDetail")
              : t(placement ? "placement.failedDetail" : "exam.failedDetail", {
                  pass: result.pass_score,
                })}
          </p>
        </div>
      </section>

      {result.unlocked_tracks.length > 0 ? (
        <section aria-labelledby="codit-exam-unlocked" className="space-y-2">
          <h2 id="codit-exam-unlocked" className="text-sm font-semibold text-[var(--text-primary)]">
            {t("exam.unlockedTitle")}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {result.unlocked_tracks.map((item) => (
              <li key={item.id}>
                <Link
                  href={trackHref(item.slug)}
                  className="flex min-h-12 items-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
                    <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5" />
                    <path d="M8 10.5V7.5a4 4 0 0 1 7.75-1.4" />
                  </svg>
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {result.review.length > 0 ? (
      <section aria-labelledby="codit-exam-review" className="space-y-3">
        <h2 id="codit-exam-review" className="text-sm font-semibold text-[var(--text-primary)]">
          {t("exam.reviewTitle")}
        </h2>
        <ol className="space-y-2">
          {result.review.map((item, index) => {
            const question = questions.find((entry) => entry.position === item.position) ?? questions[index];
            if (!question) return null;
            const chosen = question.options[item.chosen];
            const correctOption =
              item.correct_index !== undefined ? question.options[item.correct_index] : undefined;
            return (
              <li
                key={item.position}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  {item.correct === undefined ? (
                    <span
                      aria-hidden="true"
                      className="codit-num mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] text-xs text-[var(--text-muted)]"
                    >
                      {index + 1}
                    </span>
                  ) : (
                    <span
                      className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                        item.correct
                          ? "bg-[var(--status-success)] text-[var(--bg-canvas)]"
                          : "bg-[var(--status-error)] text-[var(--bg-canvas)]"
                      }`}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {item.correct ? <path d="M20 6 9 17l-5-5" /> : <path d="M18 6 6 18M6 6l12 12" />}
                      </svg>
                      <span className="sr-only">{item.correct ? t("exam.correct") : t("exam.wrong")}</span>
                    </span>
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <p className="text-sm font-medium leading-snug text-[var(--text-primary)]">
                      <span className="codit-num text-[var(--text-muted)]">{index + 1}. </span>
                      {question.prompt}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t("exam.yourAnswer")}{" "}
                      <span className="whitespace-pre-line font-mono text-[var(--text-primary)]">{chosen}</span>
                    </p>
                    {item.correct === false && correctOption !== undefined ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t("exam.correctAnswer")}{" "}
                        <span className="whitespace-pre-line font-mono text-[var(--status-success)]">{correctOption}</span>
                      </p>
                    ) : null}
                    {item.explanation ? (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{item.explanation}</p>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        {!result.passed ? (
          <p className="text-xs leading-relaxed text-[var(--text-muted)]">{t("exam.failedReviewHint")}</p>
        ) : null}
      </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {result.passed ? (
          <Link
            href={placement ? "/trilhas" : trackHref(track.slug)}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            {t(placement ? "lesson.seeTracks" : "exam.backToTrack")}
          </Link>
        ) : (
          <>
            <button
              type="button"
              onClick={restart}
              disabled={cooldown > 0}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--accent-primary)] px-5 text-sm font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cooldown > 0 ? t("exam.retryIn", { seconds: cooldown }) : t("exam.retry")}
            </button>
            <Link
              href={trackHref(track.slug)}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--border-subtle)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t(placement ? "exam.backToTrack" : "exam.reviewTrack")}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

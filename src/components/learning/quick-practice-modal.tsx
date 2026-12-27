"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { LessonBlocksEditor } from "@/components/learning/interactive/lesson-blocks-editor";
import { LessonOrderEditor } from "@/components/learning/interactive/lesson-order-editor";
import { LessonSceneStage } from "@/components/learning/scenes/lesson-scene-stage";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitAppToast, emitProblemToast } from "@/lib/app-toast";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { LessonReviewScheduleResult } from "@/lib/supabase/database.types";
import type { AssertRunSummary } from "@/modules/learning/assert-runner";
import {
  getLessonLanguageMeta,
  runLessonForLanguage,
} from "@/modules/learning/lesson-language-runner";
import { getBadgeMeta } from "@/modules/learning/learning-schemas";
import {
  hasEmptyBlocks,
  parseLessonInteraction,
  resolveInteractiveCode,
} from "@/modules/learning/lesson-interaction";
import type { NormalizedLesson } from "@/modules/learning/learning-service";
import type { PyodideLoadProgress } from "@/modules/learning/pyodide-runner";
import {
  completeDailyChallenge,
  scheduleLessonReview,
} from "@/modules/learning/review-service";
import { formatNextReviewLabel } from "@/modules/learning/spaced-repetition";
import { usePythonWarmup } from "@/modules/sandbox/use-python-warmup";

export type QuickPracticeMode = "review" | "daily_challenge";

export interface QuickPracticeTarget {
  mode: QuickPracticeMode;
  lesson: NormalizedLesson;
  trackTitle: string;
  xpBonus?: number;
  completedToday?: boolean;
}

interface QuickPracticeModalProps {
  target: QuickPracticeTarget | null;
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
}

export function QuickPracticeModal({
  target,
  onClose,
  onCompleted,
}: QuickPracticeModalProps) {
  if (!target) {
    return null;
  }

  return (
    <QuickPracticeModalContent
      key={`${target.mode}:${target.lesson.id}`}
      target={target}
      onClose={onClose}
      onCompleted={onCompleted}
    />
  );
}

function QuickPracticeModalContent({
  target,
  onClose,
  onCompleted,
}: {
  target: QuickPracticeTarget;
  onClose: () => void;
  onCompleted: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const modalRef = useRef<HTMLDivElement | null>(null);
  const interaction = useMemo(
    () => parseLessonInteraction(target.lesson.content_md),
    [target.lesson.content_md],
  );
  const starterCode = resolveInteractiveCode(interaction, target.lesson.slug, target.lesson.starter_code);
  const [code, setCode] = useState(starterCode);
  const [editorKey, setEditorKey] = useState(0);
  const [runSeq, setRunSeq] = useState(0);
  const blocksIncomplete = hasEmptyBlocks(interaction, code);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runSummary, setRunSummary] = useState<AssertRunSummary | null>(null);
  const [pyodideProgress, setPyodideProgress] =
    useState<PyodideLoadProgress | null>(null);
  const [scheduledReview, setScheduledReview] =
    useState<LessonReviewScheduleResult | null>(null);

  useDialogA11y({
    open: true,
    containerRef: modalRef,
    onClose,
  });

  const isPython = target.lesson.language.toLowerCase() === "python";
  usePythonWarmup(isPython);
  const languageMeta = getLessonLanguageMeta(target.lesson.language);
  const isDaily = target.mode === "daily_challenge";

  async function handleRun() {
    if (!target || running || saving || blocksIncomplete) {
      return;
    }

    setRunning(true);
    try {
      const summary = await runLessonForLanguage(
        target.lesson.language,
        code,
        target.lesson.test_cases,
        { onPyodideProgress: (progress) => setPyodideProgress(progress) },
      );

      setRunSummary(summary);
      setRunSeq((current) => current + 1);
      if (isPython) {
        setPyodideProgress(null);
      }

      if (summary.timedOut) {
        emitAppToast({
          tone: "warning",
          title: t("lesson.toast.timeout"),
          detail: isPython
            ? t("quickPractice.yourPythonCodeWentOver5")
            : t("quickPractice.yourCodeWentOverLimitCheck", { limit: languageMeta.timeoutLabel }),
        });
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      setSaving(true);
      try {
        if (isDaily) {
          const failedCaseIds = summary.results
            .filter((r) => !r.passed)
            .map((r) => r.id);
          const result = await completeDailyChallenge(
            {
              lessonId: target.lesson.id,
              code,
              passed: summary.passed,
              passedCases: summary.passedCount,
              totalCases: summary.totalCount,
              executionMs: summary.executionMs,
              hintLevelUsed: 0,
              failedCaseIds,
            },
            client,
          );
          if (result.review) {
            setScheduledReview(result.review);
          }

          if (summary.passed) {
            if (result.already_claimed) {
              emitAppToast({
                tone: "info",
                title: t("quickPractice.dailyChallengeAlreadyDoneToday"),
                detail:
                  t("quickPractice.yourTestsPassedAndTheReview"),
              });
            } else {
              const badgeText =
                result.newly_unlocked_badges.length > 0
                  ? ` ${t("quickPractice.newBadges", { names: result.newly_unlocked_badges.map((id) => getBadgeMeta(id).label).join(", ") })}`
                  : "";
              emitAppToast({
                tone: "success",
                title: t("quickPractice.dailyChallengeDoneXpXp", { xp: result.xp_earned }),
                detail: `${t(result.current_streak === 1 ? "quickPractice.streakOne" : "quickPractice.streakMany", { count: result.current_streak })}${badgeText}`,
              });
            }
            await onCompleted();
          }
        } else {
          const review = await scheduleLessonReview(
            {
              lessonId: target.lesson.id,
              passed: summary.passed,
              hintLevelUsed: 0,
            },
            client,
          );
          setScheduledReview(review);

          if (summary.passed) {
            const badgeText =
              review.newly_unlocked_badges &&
              review.newly_unlocked_badges.length > 0
                ? ` ${t("quickPractice.newBadges", { names: review.newly_unlocked_badges.map((id) => getBadgeMeta(id).label).join(", ") })}`
                : "";
            emitAppToast({
              tone: "success",
              title: t("quickPractice.reviewDone"),
              detail: `${t("quickPractice.nextReview", { when: formatNextReviewLabel(review.next_review_at) })}${badgeText}`,
            });
            await onCompleted();
          } else {
            emitAppToast({
              tone: "warning",
              title: t("quickPractice.thisReviewNeedsMorePractice"),
              detail: t("quickPractice.earlier", { when: formatNextReviewLabel(review.next_review_at) }),
            });
          }
        }
      } catch (err) {
        emitProblemToast(
          createProblemDetails({
            type: isDaily
              ? "https://codit.app/problems/daily-challenge-save-failed"
              : "https://codit.app/problems/lesson-review-save-failed",
            status: 500,
            title: isDaily
              ? t("quickPractice.couldNotSaveTheDailyChallenge")
              : t("quickPractice.couldNotScheduleTheReview"),
            detail:
              err instanceof Error
                ? err.message
                : t("quickPractice.theTestsRanButSavingFailed"),
          }),
        );
      } finally {
        setSaving(false);
      }
    } catch (err) {
      emitAppToast({
        tone: "error",
        title: t("lesson.toast.runFailed"),
        detail: err instanceof Error ? err.message : t("lesson.unexpectedError"),
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-practice-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        ref={modalRef}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
      >
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
              <span>
                {isDaily ? t("practice.dailyTitle") : t("practice.reviewTitle")}
              </span>
              <span aria-hidden="true">/</span>
              <span>{target.trackTitle}</span>
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)]">
                {languageMeta.label}
              </span>
              {isDaily ? (
                <span className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                  +{target.xpBonus ?? 25} XP
                </span>
              ) : null}
            </div>
            <h2
              id="quick-practice-modal-title"
              className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-lg"
            >
              {target.lesson.title}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/trilhas/licao?slug=${encodeURIComponent(target.lesson.slug)}`}
              onClick={onClose}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {t("learning.openLesson")}
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t("common.close")}
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {target.lesson.summary ? (
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              {target.lesson.summary}
            </p>
          ) : null}

          {interaction?.scene ? (
            <LessonSceneStage
              scene={interaction.scene}
              status={running ? "running" : runSummary ? (runSummary.passed ? "success" : "fail") : "idle"}
              progress={runSummary && runSummary.totalCount > 0 ? runSummary.passedCount / runSummary.totalCount : 0}
              passedCount={runSummary?.passedCount ?? 0}
              totalCount={runSummary?.totalCount ?? target.lesson.test_cases.length}
              runKey={runSeq}
              language={target.lesson.language}
            />
          ) : null}

          <section
            aria-label={t("quickPractice.quickCodeEditor")}
            className={`overflow-hidden rounded-lg border border-[var(--border-subtle)] ${
              interaction?.mode === "blocks" || interaction?.mode === "order"
                ? "bg-[var(--bg-surface)]"
                : "codit-code-surface bg-[var(--bg-code)]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
              <span className="font-mono text-xs text-[var(--text-secondary)]">
                {languageMeta.fileName.replace(/^[a-z]+/, "revisao")}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCode(starterCode);
                    setEditorKey((current) => current + 1);
                    setRunSummary(null);
                  }}
                  disabled={running || saving}
                  className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-strong)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  {t("lesson.resetCode")}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRun()}
                  disabled={running || saving || blocksIncomplete}
                  title={blocksIncomplete ? t("lesson.blocks.fillFirst") : undefined}
                  className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1 font-mono text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
                >
                  {running
                    ? t("lesson.running")
                    : saving
                      ? t("common.saving")
                      : t("quickPractice.checkSolution")}
                </button>
              </div>
            </div>

            {interaction?.mode === "blocks" && interaction.blocks ? (
              <LessonBlocksEditor
                key={editorKey}
                template={interaction.blocks.template}
                chips={interaction.blocks.chips}
                language={target.lesson.language}
                seed={target.lesson.slug}
                initialCode={code}
                disabled={running || saving}
                onChange={(nextCode) => setCode(nextCode)}
              />
            ) : interaction?.mode === "order" && interaction.order ? (
              <LessonOrderEditor
                key={editorKey}
                lines={interaction.order.lines}
                language={target.lesson.language}
                seed={target.lesson.slug}
                initialCode={code}
                disabled={running || saving}
                onChange={setCode}
              />
            ) : (
              <textarea
                aria-label={t("quickPractice.quickReviewCode")}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                spellCheck={false}
                rows={10}
                className="block w-full resize-y bg-transparent p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)] focus:outline-none sm:text-sm"
              />
            )}
          </section>

          {pyodideProgress && pyodideProgress.stage !== "ready" ? (
            <div
              role="status"
              className="rounded-lg border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-3.5 py-2.5 font-mono text-xs text-[var(--text-primary)]"
            >
              {pyodideProgress.label} ({pyodideProgress.percent}%)
            </div>
          ) : null}

          {scheduledReview ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 font-mono text-xs"
            >
              <span className="text-[var(--text-secondary)]">
                {t("quickPractice.nextReviewScheduled")}{" "}
                <strong className="text-[var(--text-primary)]">
                  {formatNextReviewLabel(scheduledReview.next_review_at)}
                </strong>
              </span>
              <span className="text-[var(--text-muted)]">
                {t("quickPractice.interval")} {scheduledReview.interval_days}{t("quickPractice.dEase")}{" "}
                {scheduledReview.ease_factor.toFixed(2)}
              </span>
            </div>
          ) : null}

          {runSummary?.runtimeError ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-3 font-mono text-xs text-[var(--status-error)]"
            >
              {runSummary.runtimeError}
            </div>
          ) : null}

          <section aria-label={t("lesson.section.cases")} className="space-y-2">
            <div className="flex items-center justify-between font-mono text-xs text-[var(--text-muted)]">
              <span>{t("lesson.section.cases")} ({target.lesson.test_cases.length})</span>
              {runSummary ? (
                <span
                  className={
                    runSummary.passed
                      ? "text-[var(--status-success)]"
                      : "text-[var(--status-error)]"
                  }
                >
                  {runSummary.passedCount}/{runSummary.totalCount} {t("quickPractice.passed")} ·{" "}
                  {runSummary.executionMs}ms
                </span>
              ) : null}
            </div>

            <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)]">
              {target.lesson.test_cases.map((tc) => {
                const res = runSummary?.results.find((r) => r.id === tc.id);
                return (
                  <li
                    key={tc.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs ${
                      !res
                        ? ""
                        : res.passed
                          ? "bg-[var(--status-success)]/5"
                          : "bg-[var(--status-error)]/5"
                    }`}
                  >
                    <span className="text-[var(--text-primary)]">
                      {tc.label}
                    </span>
                    <span
                      className={`font-mono ${
                        !res
                          ? "text-[var(--text-muted)]"
                          : res.passed
                            ? "text-[var(--status-success)]"
                            : "text-[var(--status-error)]"
                      }`}
                    >
                      {!res
                        ? t("firstSteps.toDo")
                        : res.passed
                          ? t("quickPractice.passed2")
                          : res.errorMessage
                            ? t("quickPractice.errorMessage", { message: res.errorMessage })
                            : `Esperado ${res.expectedFormatted}, obtido ${res.actualFormatted}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

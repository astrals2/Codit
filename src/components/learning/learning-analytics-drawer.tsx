"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { SkeletonList } from "@/components/ui/skeleton";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  fetchLearningRetentionAnalytics,
  type LearningAnalyticsPayload,
} from "@/modules/learning/learning-analytics-service";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface LearningAnalyticsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  trackSlug?: string | null;
}

function formatDurationSeconds(seconds: number): string {
  if (!seconds || seconds <= 0) {
    return "0s";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins === 0) {
    return `${secs}s`;
  }
  return `${mins}m ${secs}s`;
}

export function LearningAnalyticsDrawer({
  isOpen,
  onClose,
  trackSlug = null,
}: LearningAnalyticsDrawerProps) {
  const { t } = useI18n();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<LearningAnalyticsPayload | null>(null);

  useDialogA11y({
    open: isOpen,
    containerRef: drawerRef,
    onClose,
  });

  const loadAnalytics = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setError(translateForScreen("projects.supabaseClientIsNotConfigured"));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await fetchLearningRetentionAnalytics(client, trackSlug);
      setPayload(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : translateForScreen("learningAnalytics.couldNotLoadTheLearningMetrics"),
      );
    } finally {
      setLoading(false);
    }
  }, [trackSlug]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;

    async function fetchInitial() {
      const client = getSupabaseClient();
      if (!client) {
        await Promise.resolve();
        if (!cancelled) {
          setError(translateForScreen("projects.supabaseClientIsNotConfigured"));
        }
        return;
      }

      await Promise.resolve();
      if (cancelled) {
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const data = await fetchLearningRetentionAnalytics(client, trackSlug);
        if (!cancelled) {
          setPayload(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : translateForScreen("learningAnalytics.couldNotLoadTheLearningMetrics"),
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchInitial();

    return () => {
      cancelled = true;
    };
  }, [isOpen, trackSlug]);

  if (!isOpen) {
    return null;
  }

  const summary = payload?.summary;
  const rows = payload?.rows ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="learning-analytics-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
    >
      <div
        ref={drawerRef}
        className="flex h-dvh w-full max-w-2xl flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="learning-analytics-title"
              className="truncate font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-lg"
            >
              {t("analytics.title")}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("analytics.subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadAnalytics()}
              disabled={loading}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              {loading ? t("analytics.loading") : t("common.retry")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {t("common.close")}
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-3 text-xs text-[var(--text-primary)]"
            >
              {error}
            </div>
          ) : null}

          {loading && !payload ? (
            <SkeletonList count={4} label={t("learningAnalytics.loadingLearningFunnel")} />
          ) : payload?.migrationMissing ? (
            <EmptyStateCard
              title={t("learningAnalytics.analyticsMigrationPending")}
              description={t("learningAnalytics.applyTheMigration20261126000004AddPython")}
            />
          ) : (
            <>
              {summary ? (
                <section
                  aria-label={t("learningAnalytics.learningOverview")}
                  className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-5 sm:divide-x sm:divide-y-0"
                >
                  <div className="p-3">
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learningAnalytics.averageCompletion")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                      {summary.avgCompletionRate}%
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learningAnalytics.averageRetention")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                      {summary.avgRetentionRate}%
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learningAnalytics.averageAttempts")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                      {summary.avgAttemptsToPass}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learningAnalytics.averageTime")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                      {formatDurationSeconds(summary.avgDurationSeconds)}
                    </p>
                  </div>
                  <div className="p-3">
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learningAnalytics.averageOctopyLevel")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                      N{summary.avgHintLevel}
                    </p>
                  </div>
                </section>
              ) : null}

              {summary?.topBottleneck ? (
                <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3.5 text-xs">
                  <p className="font-semibold text-[var(--text-primary)]">
                    {t("learningAnalytics.mainBottleneckFound")} {summary.topBottleneck.lessonTitle}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[var(--text-secondary)]">
                    {t("learningAnalytics.checkThatFailsMost")}{summary.topBottleneck.assertionLabel}&rdquo; (
                    {summary.topBottleneck.failCount}{" "}
                    {summary.topBottleneck.failCount === 1 ? "falha" : "falhas"}).
                  </p>
                </div>
              ) : null}

              {rows.length === 0 ? (
                <EmptyStateCard
                  title={t("learningAnalytics.noLessonsRecordedYet")}
                  description={t("learningAnalytics.oncePythonOrWebExercisesAre")}
                />
              ) : (
                <section aria-label={t("gamePlus.dropoff.title")} className="space-y-3">
                  <h3 className="font-mono text-xs font-medium text-[var(--text-muted)]">
                    {t("gamePlus.dropoff.title")} ({rows.length})
                  </h3>

                  <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                    {rows.map((row) => (
                      <li
                        key={row.lesson_id}
                        className="py-4 transition-colors hover:bg-[var(--bg-elevated)]/30"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--text-primary)]">
                              {row.lesson_title}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {row.track_title}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                              {row.completion_rate}{t("learningAnalytics.finished")}
                            </span>
                            {(row.review_total_count ?? 0) > 0 ? (
                              <span className="rounded-md border border-[var(--status-success)]/35 bg-[var(--status-success)]/10 px-2 py-0.5 font-mono text-xs font-medium text-[var(--status-success)]">
                                {row.retention_rate ?? 0}{t("learningAnalytics.retention")}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent-primary)] transition-all"
                            style={{
                              width: `${Math.min(100, Math.max(0, row.completion_rate))}%`,
                            }}
                          />
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-2 font-mono text-xs sm:grid-cols-3">
                          <div>
                            <span className="text-[var(--text-muted)]">{t("learningAnalytics.attempts")}</span>{" "}
                            <strong className="font-medium text-[var(--text-primary)]">
                              {row.total_attempts} {t("learningAnalytics.average")} {row.avg_attempts_to_pass})
                            </strong>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">{t("learningAnalytics.averageTime2")}</span>{" "}
                            <strong className="font-medium text-[var(--text-primary)]">
                              {formatDurationSeconds(row.avg_duration_seconds)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[var(--text-muted)]">{t("learningAnalytics.hint")}</span>{" "}
                            <strong className="font-medium text-[var(--text-primary)]">
                              N{row.avg_hint_level} {t("learningAnalytics.maxL")}{row.max_hint_level_used})
                            </strong>
                          </div>
                        </div>

                        {row.top_failed_assertion_label ? (
                          <p className="mt-2.5 rounded-md border border-[var(--status-error)]/30 bg-[var(--status-error)]/10 px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]">
                            <span className="font-semibold text-[var(--status-error)]">
                              {t("learningAnalytics.assertThatFailsMost")}
                            </span>{" "}
                            {row.top_failed_assertion_label} (
                            {row.top_failed_assertion_count}x)
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

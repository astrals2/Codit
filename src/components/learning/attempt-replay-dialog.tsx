"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  createReplayCursor,
  formatDuration,
  summarizeTimeline,
} from "@/modules/learning/attempt-recorder";
import {
  getAttemptTimeline,
  listAttemptTimelines,
  type AttemptTimelineDetail,
  type AttemptTimelineSummary,
} from "@/modules/learning/attempt-timeline-service";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const SPEEDS = [1, 4, 16] as const;
const TICK_MS = 100;

const BUTTON =
  "inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] px-2.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40";

function ReplayPlayer({ detail }: { detail: AttemptTimelineDetail }) {
  const { t } = useI18n();
  const cursor = useMemo(() => createReplayCursor(detail.events), [detail.events]);
  const insights = useMemo(() => summarizeTimeline(detail.events), [detail.events]);
  const duration = Math.max(cursor.durationMs, 1);
  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(4);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setTimeMs((current) => {
        const next = current + TICK_MS * speed;
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [playing, speed, duration]);

  const index = cursor.indexAtTime(timeMs);
  const code = cursor.codeAt(index);
  const lastRun = cursor.lastRunAt(index);
  const lines = code.split("\n");

  function togglePlay() {
    if (!playing && timeMs >= duration) setTimeMs(0);
    setPlaying((value) => !value);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={togglePlay} className={BUTTON} aria-pressed={playing}>
          {playing ? t("admin.announcements.pause") : timeMs >= duration ? t("attemptReplayDialog.watchAgain") : t("lesson.explainer.play")}
        </button>
        <div role="group" aria-label={t("attemptReplay.speed")} className="flex items-center gap-1">
          {SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setSpeed(value)}
              aria-pressed={speed === value}
              className={`${BUTTON} ${speed === value ? "border-[var(--accent-primary)] text-[var(--accent-primary)]" : ""}`}
            >
              {value}x
            </button>
          ))}
        </div>
        <span className="ml-auto font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {formatDuration(timeMs)} / {formatDuration(duration)}
        </span>
      </div>

      <div className="relative pt-3">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-3">
          {detail.events.map((event, eventIndex) => {
            if (event[1] !== "r" && event[1] !== "p") return null;
            const left = `${Math.min(100, (event[0] / duration) * 100)}%`;
            const tone =
              event[1] === "p"
                ? "bg-[var(--status-warning)]"
                : event[3] > 0 && event[2] === event[3]
                  ? "bg-[var(--status-success)]"
                  : "bg-[var(--status-error)]";
            return (
              <span
                key={eventIndex}
                className={`absolute top-0 h-2.5 w-1 -translate-x-1/2 rounded-sm ${tone}`}
                style={{ left }}
              />
            );
          })}
        </div>
        <input
          type="range"
          min={0}
          max={duration}
          step={TICK_MS}
          value={Math.min(timeMs, duration)}
          onChange={(event) => {
            setPlaying(false);
            setTimeMs(Number(event.target.value));
          }}
          aria-label={t("attemptReplayDialog.positionOnTheTimeline")}
          aria-valuetext={formatDuration(timeMs)}
          className="w-full accent-[var(--accent-primary)]"
        />
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
        <span>
          {t("attemptReplayDialog.currentRun")}{" "}
          <strong className="font-mono font-medium text-[var(--text-primary)]">
            {lastRun ? `${lastRun[2]}/${lastRun[3]} testes` : t("attemptReplayDialog.noneYet")}
          </strong>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-1 rounded-sm bg-[var(--status-success)]" />
          aprovado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-1 rounded-sm bg-[var(--status-error)]" />
          falhou
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-1 rounded-sm bg-[var(--status-warning)]" />
          colagem
        </span>
      </div>

      <ol
        aria-label={t("attemptReplayDialog.codeAtThisPointOfThe")}
        className="max-h-[22rem] overflow-auto rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] py-2 font-mono text-xs leading-6"
      >
        {lines.map((text, lineIndex) => (
          <li key={lineIndex} className="grid grid-cols-[2.5rem_1fr] pr-3">
            <span className="select-none pr-3 text-right tabular-nums text-[var(--text-muted)]">
              {lineIndex + 1}
            </span>
            <span className="whitespace-pre text-[var(--text-primary)]">{text || " "}</span>
          </li>
        ))}
      </ol>

      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-[var(--text-muted)]">{t("attemptReplayDialog.runs")}</dt>
          <dd className="font-mono tabular-nums text-[var(--text-primary)]">{detail.runCount}</dd>
        </div>
        <div>
          <dt className="text-[var(--text-muted)]">{t("attemptReplayDialog.firstPass")}</dt>
          <dd className="font-mono tabular-nums text-[var(--text-primary)]">
            {insights.firstPassMs === null ? t("attemptReplayDialog.didNotPass") : formatDuration(insights.firstPassMs)}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--text-muted)]">{t("attemptReplay.longestPause")}</dt>
          <dd className="font-mono tabular-nums text-[var(--text-primary)]">
            {formatDuration(insights.longestPauseMs)}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--text-muted)]">{t("attemptReplayDialog.pastedText")}</dt>
          <dd className="font-mono tabular-nums text-[var(--text-primary)]">
            {detail.pastedChars > 0 ? `${detail.pastedChars} caracteres` : t("attemptReplayDialog.none")}
          </dd>
        </div>
      </dl>
    </div>
  );
}

interface AttemptReplayDialogProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  lessonId: string | null;
  title: string;
}

export function AttemptReplayDialog({
  open,
  onClose,
  userId,
  lessonId,
  title,
}: AttemptReplayDialogProps) {
  const { t, formatDate } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [items, setItems] = useState<AttemptTimelineSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AttemptTimelineDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useDialogA11y({ open, containerRef, onClose });

  useEffect(() => {
    if (!open) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    listAttemptTimelines(userId, lessonId, client)
      .then((rows) => {
        if (cancelled) return;
        setItems(rows);
        setSelectedId(rows[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : translateForScreen("attemptReplayDialog.couldNotLoad"));
      });
    return () => {
      cancelled = true;
    };
  }, [open, userId, lessonId]);

  useEffect(() => {
    if (!selectedId) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    getAttemptTimeline(selectedId, client)
      .then((value) => {
        if (!cancelled) setDetail(value);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : translateForScreen("attemptReplayDialog.couldNotLoad"));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/55 px-4 py-10"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attempt-replay-title"
        className="w-full max-w-4xl overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-12px_rgb(0_0_0/0.45)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <div className="min-w-0">
            <h2 id="attempt-replay-title" className="truncate text-sm font-semibold text-[var(--text-primary)]">
              {title}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t("attemptReplayDialog.seeHowTheCodeChangedFrom")}
            </p>
          </div>
          <button type="button" onClick={onClose} className={BUTTON}>
            {t("common.close")}
          </button>
        </div>

        {error ? (
          <p role="alert" className="px-4 py-6 text-sm text-[var(--status-error)]">
            {error}
          </p>
        ) : items === null ? (
          <p className="px-4 py-6 text-sm text-[var(--text-secondary)]">{t("attemptReplayDialog.loadingAttempts")}</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--text-secondary)]">
            {t("attemptReplayDialog.noAttemptsRecordedYetFromNow")}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[14rem_minmax(0,1fr)]">
            <ul className="max-h-[28rem] divide-y divide-[var(--border-subtle)] overflow-y-auto border-b border-[var(--border-subtle)] md:border-r md:border-b-0">
              {items.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setDetail(null);
                        setSelectedId(item.id);
                      }}
                      aria-current={isSelected ? "true" : undefined}
                      className={`w-full space-y-0.5 px-3 py-2.5 text-left text-xs transition-colors ${
                        isSelected ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      {lessonId === null ? (
                        <span className="block truncate font-medium text-[var(--text-primary)]">
                          {item.lesson_title}
                        </span>
                      ) : null}
                      <span className="block text-[var(--text-secondary)]">
                        {formatDate(new Date(item.created_at), {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span
                        className={`block font-mono tabular-nums ${
                          item.passed ? "text-[var(--status-success)]" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {item.final_passed_cases}/{item.total_cases} · {formatDuration(item.duration_ms)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="min-w-0 p-4">
              {detail ? (
                <ReplayPlayer key={detail.id} detail={detail} />
              ) : (
                <p className="text-sm text-[var(--text-secondary)]">{t("attemptReplay.opening")}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

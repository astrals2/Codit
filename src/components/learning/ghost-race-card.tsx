"use client";

import { useEffect, useMemo, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  formatDuration,
  ghostProgressAt,
  summarizeTimeline,
  type TimelineEvent,
} from "@/modules/learning/attempt-recorder";
import {
  getAttemptTimeline,
  listAttemptTimelines,
  pickGhostTimeline,
  type AttemptTimelineSummary,
} from "@/modules/learning/attempt-timeline-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface GhostRaceCardProps {
  userId: string;
  lessonId: string;
  /** Último resultado dos testes nesta lição (atualiza a barra do aluno). */
  latestRun: { passed: number; total: number; allPassed: boolean } | null;
  onStart: () => void;
  onOpenReplays: () => void;
}

type RaceState =
  | { phase: "idle" }
  | { phase: "running"; startedAt: number; events: TimelineEvent[]; targetMs: number }
  | { phase: "done"; elapsedMs: number; targetMs: number };

/** Corrida contra a própria melhor tentativa gravada nesta lição. */
export function GhostRaceCard({
  userId,
  lessonId,
  latestRun,
  onStart,
  onOpenReplays,
}: GhostRaceCardProps) {
  const { t } = useI18n();
  const [ghost, setGhost] = useState<AttemptTimelineSummary | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [race, setRace] = useState<RaceState>({ phase: "idle" });
  const [now, setNow] = useState(() => Date.now());
  const [loadingGhost, setLoadingGhost] = useState(false);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    listAttemptTimelines(userId, lessonId, client)
      .then((rows) => {
        if (cancelled) return;
        setAttempts(rows.length);
        setGhost(pickGhostTimeline(rows));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId, lessonId]);

  useEffect(() => {
    if (race.phase !== "running") return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [race.phase]);

  useEffect(() => {
    if (race.phase !== "running" || !latestRun?.allPassed) return;
    const elapsedMs = Date.now() - race.startedAt;
    const timer = window.setTimeout(
      () => setRace({ phase: "done", elapsedMs, targetMs: race.targetMs }),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [latestRun, race]);

  const ghostNow = useMemo(() => {
    if (race.phase !== "running") return null;
    return ghostProgressAt(race.events, now - race.startedAt);
  }, [race, now]);

  if (!ghost && attempts === 0) return null;

  async function startRace() {
    if (!ghost) return;
    const client = getSupabaseClient();
    if (!client) return;
    setLoadingGhost(true);
    try {
      const detail = await getAttemptTimeline(ghost.id, client);
      const insights = summarizeTimeline(detail.events);
      onStart();
      setNow(Date.now());
      setRace({
        phase: "running",
        startedAt: Date.now(),
        events: detail.events,
        targetMs: insights.firstPassMs ?? detail.durationMs,
      });
    } finally {
      setLoadingGhost(false);
    }
  }

  const replayButton =
    attempts > 0 ? (
      <button
        type="button"
        onClick={onOpenReplays}
        className="min-h-8 rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        {t("ghostRace.watchAttempts")} ({attempts})
      </button>
    ) : null;

  return (
    <section
      aria-labelledby="ghost-race-title"
      className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ghost-race-title" className="text-sm font-semibold text-[var(--text-primary)]">
          {race.phase === "running" ? t("ghostRace.raceAgainstYourBestTime") : t("ghostRace.yourHistoryInThisLesson")}
        </h2>
        {race.phase === "running" ? (
          <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
            {formatDuration(now - race.startedAt)} · {t("ghostRace.record")} {formatDuration(race.targetMs)}
          </span>
        ) : null}
      </div>

      {race.phase === "idle" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {ghost
              ? t(ghost.run_count === 1 ? "ghostRace.bestOne" : "ghostRace.bestMany", {
                  time: formatDuration(ghost.duration_ms),
                  count: ghost.run_count,
                })
              : t("ghostRace.youHaveNotPassedThisLesson")}
          </p>
          <div className="flex flex-wrap gap-2">
            {replayButton}
            {ghost ? (
              <button
                type="button"
                onClick={() => void startRace()}
                disabled={loadingGhost}
                className="min-h-8 rounded-md bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                {loadingGhost ? t("share.action.working") : t("ghostRace.raceAgainstTheRecord")}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {race.phase === "running" && ghostNow ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { label: t("ghostRace.youNow"), passed: latestRun?.passed ?? 0, total: latestRun?.total ?? ghostNow.total, mine: true },
            { label: t("ghostRace.youAtYourBest"), passed: ghostNow.passed, total: ghostNow.total || latestRun?.total || 0, mine: false },
          ].map((row) => {
            const percent = row.total > 0 ? Math.round((row.passed / row.total) * 100) : 0;
            return (
              <div key={row.label} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className={row.mine ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}>
                    {row.label}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {row.passed}/{row.total}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ease-out ${row.mine ? "bg-[var(--accent-primary)]" : "bg-[var(--text-muted)]"}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {race.phase === "done" ? (
        <div className="flex flex-wrap items-center justify-between gap-3" role="status">
          <p className="text-sm text-[var(--text-primary)]">
            {race.elapsedMs < race.targetMs
              ? t("ghostRace.newBestTimeTimeDiffFaster", { time: formatDuration(race.elapsedMs), diff: formatDuration(race.targetMs - race.elapsedMs) })
              : t("ghostRace.finishedInTimeDiffShortOf", { time: formatDuration(race.elapsedMs), diff: formatDuration(race.elapsedMs - race.targetMs) })}
          </p>
          <div className="flex gap-2">
            {replayButton}
            <button
              type="button"
              onClick={() => setRace({ phase: "idle" })}
              className="min-h-8 rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {t("common.close")}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

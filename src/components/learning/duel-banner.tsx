"use client";

import { useEffect, useState } from "react";
import {
  describeDuelOutcome,
  duelRemainingMs,
  type CodeDuel,
} from "@/modules/learning/code-duel-service";
import { formatDuration } from "@/modules/learning/attempt-recorder";
import { useI18n } from "@/modules/i18n/i18n-provider";

function ProgressRow({
  label,
  passed,
  total,
  highlight,
}: {
  label: string;
  passed: number;
  total: number;
  highlight: boolean;
}) {
  const percent = total > 0 ? Math.round((passed / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className={highlight ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}>
          {label}
        </span>
        <span className="font-mono tabular-nums text-[var(--text-secondary)]">
          {passed}/{total}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`Testes aprovados: ${label}`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={passed}
        className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-out ${
            highlight ? "bg-[var(--accent-primary)]" : "bg-[var(--text-muted)]"
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** Placar do duelo aberto na lição. */
export function DuelBanner({ duel, userId }: { duel: CodeDuel; userId: string }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (duel.status !== "active" && duel.status !== "pending") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [duel.status]);

  const outcome = describeDuelOutcome(duel, userId);
  const remaining = duelRemainingMs(duel, now);
  const elapsed = duel.started_at ? Math.max(0, now - Date.parse(duel.started_at)) : 0;

  const headline =
    duel.status === "pending"
      ? duel.role === "challenger"
        ? t("duelBanner.waitingForUsernameToAcceptThe", { username: duel.other_username })
        : t("duelBanner.usernameChallengedYou", { username: duel.other_username })
      : duel.status === "active"
        ? `Duelo contra @${duel.other_username}`
        : outcome === "won"
          ? t("duelBanner.youBeatUsername", { username: duel.other_username })
          : outcome === "lost"
            ? `@${duel.other_username} venceu este duelo`
            : t("duelBanner.duelFinished");

  return (
    <section
      aria-labelledby="duel-banner-title"
      aria-live="polite"
      className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="duel-banner-title" className="text-sm font-semibold text-[var(--text-primary)]">
          {headline}
        </h2>
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {duel.status === "active"
            ? `${formatDuration(elapsed)} · restam ${formatDuration(remaining ?? 0)}`
            : duel.my_finished_ms !== null
              ? t("duelBanner.yourTimeTime", { time: formatDuration(duel.my_finished_ms) })
              : duel.other_finished_ms !== null
                ? t("duelBanner.timeOfUsernameTime", { username: duel.other_username, time: formatDuration(duel.other_finished_ms) })
                : null}
        </span>
      </div>
      {duel.status === "pending" ? (
        <p className="text-xs text-[var(--text-secondary)]">
          {duel.role === "challenger"
            ? t("duelBanner.theClockStartsWhenYourFriend")
            : t("duelBanner.acceptTheChallengeOnTheTracks")}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <ProgressRow label={t("gamePlus.pair.you")} passed={duel.my_passed} total={duel.total_cases} highlight />
          <ProgressRow
            label={`@${duel.other_username}`}
            passed={duel.other_passed}
            total={duel.total_cases}
            highlight={false}
          />
        </div>
      )}
      {duel.status === "active" ? (
        <p className="text-[11px] text-[var(--text-muted)]">
          {t("duelBanner.whoeverPassesEveryTestFirstWins")}
        </p>
      ) : null}
    </section>
  );
}

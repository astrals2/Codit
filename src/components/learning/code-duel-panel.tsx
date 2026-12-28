"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import { formatDuration } from "@/modules/learning/attempt-recorder";
import {
  cancelCodeDuel,
  createCodeDuel,
  describeDuelOutcome,
  duelRemainingMs,
  listMyCodeDuels,
  respondCodeDuel,
  type CodeDuel,
} from "@/modules/learning/code-duel-service";
import { listUserFriendships } from "@/modules/social/social-friendships-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface FriendOption {
  id: string;
  username: string;
  fullName: string | null;
}

const SECONDARY_BUTTON =
  "inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50";
const PRIMARY_BUTTON =
  "inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60";

function lessonHref(duel: CodeDuel): string {
  return `/trilhas/licao?slug=${encodeURIComponent(duel.lesson_slug)}&duelo=${encodeURIComponent(duel.id)}`;
}

function DuelRow({
  duel,
  userId,
  highlighted,
  busy,
  onRespond,
  onCancel,
}: {
  duel: CodeDuel;
  userId: string;
  highlighted: boolean;
  busy: boolean;
  onRespond: (accept: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const outcome = describeDuelOutcome(duel, userId);
  const remaining = duelRemainingMs(duel);
  const incoming = duel.status === "pending" && duel.role === "opponent";

  const statusText =
    duel.status === "pending"
      ? incoming
        ? t("codeDuel.invited")
        : t("codeDuel.waitingForAReply")
      : duel.status === "active"
        ? t("codeDuel.inProgressMineTotalAgainstTheirs", { mine: duel.my_passed, total: duel.total_cases, theirs: duel.other_passed, total2: duel.total_cases })
        : outcome === "won"
          ? duel.my_finished_ms !== null
            ? t("codeDuel.wonIn", { time: formatDuration(duel.my_finished_ms) })
            : t("codeDuel.won")
          : outcome === "lost"
            ? t("codeDuel.lost")
            : duel.status === "declined"
              ? t("codeDuel.declined")
              : duel.status === "expired"
                ? t("codeDuel.expired")
                : duel.status === "cancelled"
                  ? t("codeDuel.cancelled")
                  : t("codeDuel.draw");

  const tone =
    outcome === "won"
      ? "text-[var(--status-success)]"
      : outcome === "lost"
        ? "text-[var(--status-error)]"
        : duel.status === "active" || incoming
          ? "text-[var(--accent-primary)]"
          : "text-[var(--text-secondary)]";

  return (
    <li
      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5 ${
        highlighted ? "bg-[var(--accent-soft)]" : ""
      }`}
    >
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
          @{duel.other_username}
          <span className="font-normal text-[var(--text-secondary)]"> · {duel.lesson_title}</span>
        </p>
        <p className={`font-mono text-[11px] tabular-nums ${tone}`}>
          {statusText}
          {remaining !== null && remaining > 0 ? t("codeDuel.expiresInTime", { time: formatDuration(remaining) }) : ""}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {incoming ? (
          <>
            <button type="button" disabled={busy} onClick={() => onRespond(false)} className={SECONDARY_BUTTON}>
              {t("gamePlus.pair.decline")}
            </button>
            <button type="button" disabled={busy} onClick={() => onRespond(true)} className={PRIMARY_BUTTON}>
              {t("gamePlus.pair.accept")}
            </button>
          </>
        ) : duel.status === "active" ? (
          <>
            <button type="button" disabled={busy} onClick={onCancel} className={SECONDARY_BUTTON}>
              {t("codeDuel.giveUp")}
            </button>
            <Link href={lessonHref(duel)} className={PRIMARY_BUTTON}>
              {t("learning.openLesson")}
            </Link>
          </>
        ) : duel.status === "pending" ? (
          <button type="button" disabled={busy} onClick={onCancel} className={SECONDARY_BUTTON}>
            {t("gamePlus.pair.cancel")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

/** Duelos de código entre amigos: convite, aceite e placar. */
export function CodeDuelPanel({
  userId,
  highlightId = null,
}: {
  userId: string;
  highlightId?: string | null;
}) {
  const { t } = useI18n();
  const [duels, setDuels] = useState<CodeDuel[]>([]);
  const [friends, setFriends] = useState<FriendOption[]>([]);
  const [opponentId, setOpponentId] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    try {
      setDuels(await listMyCodeDuels(client));
    } catch {
      // Sem a migração aplicada, o painel apenas não aparece.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    const timer = window.setTimeout(() => void reload(), 0);
    listUserFriendships(userId, client)
      .then((bundle) => {
        if (cancelled) return;
        setFriends(
          bundle.friends.map((item) => ({
            id: item.profile.id,
            username: item.profile.username,
            fullName: item.profile.full_name ?? null,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, reload]);

  async function run(
    id: string,
    action: () => Promise<unknown>,
    success?: { title: string; detail: string },
  ) {
    setBusyId(id);
    try {
      await action();
      if (success) emitAppToast({ tone: "success", ...success });
      await reload();
    } catch (err) {
      emitAppToast({
        tone: "error",
        title: "Duelo",
        detail: err instanceof Error ? err.message : t("certificateVerifier.tryAgainInAMoment"),
      });
    } finally {
      setBusyId(null);
    }
  }

  if (!loaded || (friends.length === 0 && duels.length === 0)) return null;

  const client = getSupabaseClient();
  const visible = duels.slice(0, 6);

  return (
    <section
      aria-labelledby="codit-duels-title"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 space-y-0.5">
          <h2
            id="codit-duels-title"
            className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
          >
            {t("codeDuel.codeDuels")}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {t("codeDuel.sameLessonSameClockWhoeverPasses")}
          </p>
        </div>
        {friends.length > 0 && client ? (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <select
              value={opponentId}
              onChange={(event) => setOpponentId(event.target.value)}
              aria-label={t("codeDuel.pickAFriendToChallenge")}
              className="min-h-8 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none sm:w-48 sm:flex-none"
            >
              <option value="">{t("codeDuel.pickAFriend")}</option>
              {friends.map((friend) => (
                <option key={friend.id} value={friend.id}>
                  @{friend.username}
                  {friend.fullName ? ` (${friend.fullName})` : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!opponentId || busyId !== null}
              onClick={() =>
                void run(
                  "new",
                  async () => {
                    await createCodeDuel(opponentId, null, client);
                    setOpponentId("");
                  },
                  {
                    title: "Desafio enviado",
                    detail: t("codeDuel.yourFriendHas24HoursTo"),
                  },
                )
              }
              className={PRIMARY_BUTTON}
            >
              {t("codeDuel.challenge")}
            </button>
          </div>
        ) : null}
      </div>

      {visible.length > 0 ? (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {visible.map((duel) => (
            <DuelRow
              key={duel.id}
              duel={duel}
              userId={userId}
              highlighted={duel.id === highlightId}
              busy={busyId !== null}
              onRespond={(accept) =>
                void run(
                  duel.id,
                  () => respondCodeDuel(duel.id, accept),
                  accept
                    ? { title: "Duelo aceito", detail: t("codeDuel.theClockHasStartedOpenThe") }
                    : undefined,
                )
              }
              onCancel={() => void run(duel.id, () => cancelCodeDuel(duel.id))}
            />
          ))}
        </ul>
      ) : (
        <p className="border-t border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)] sm:px-5">
          {t("codeDuel.noDuelsYetChallengeAFriend")}
        </p>
      )}
    </section>
  );
}

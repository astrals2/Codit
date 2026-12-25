"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type { ClassroomLiveStatusRow } from "@/lib/supabase/database.types";
import {
  classroomLiveTopic,
  deriveLiveBoardState,
  endClassroomLiveSession,
  getMyActiveLiveSessions,
  listLiveStatuses,
  LIVE_NOTE_MAX,
  sendClassroomLiveNote,
  sortLiveStatuses,
  startClassroomLiveSession,
  type ActiveLiveSession,
  type LiveBoardState,
} from "@/modules/classroom/classroom-live-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";

interface StudentInfo {
  user_id: string;
  username: string;
  full_name: string | null;
}

interface LessonOption {
  id: string;
  title: string;
}

const STATE_TONE: Record<LiveBoardState, string> = {
  help: "border-[var(--status-warning)]/50 bg-[var(--status-warning)]/10 text-[var(--status-warning)]",
  failing: "border-[var(--status-error)]/40 bg-[var(--status-error)]/10 text-[var(--status-error)]",
  working: "border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] text-[var(--accent-primary)]",
  idle: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]",
  passed: "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]",
  away: "border-[var(--border-subtle)] bg-transparent text-[var(--text-muted)]",
};

const BUTTON_PRIMARY =
  "min-h-9 rounded-md bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50";
const BUTTON_GHOST =
  "min-h-9 rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50";

function errorToast(title: string, error: unknown) {
  emitAppToast({
    tone: "error",
    title,
    detail: error instanceof Error ? error.message : title,
  });
}

/** Painel do professor durante a aula ao vivo: estado de cada aluno, código e orientações. */
export function ClassroomLiveBoard({
  classroomId,
  students,
  lessons,
}: {
  classroomId: string;
  students: readonly StudentInfo[];
  lessons: readonly LessonOption[];
}) {
  const { t } = useI18n();
  const [session, setSession] = useState<ActiveLiveSession | null>(null);
  const [checked, setChecked] = useState(false);
  const [statuses, setStatuses] = useState<ClassroomLiveStatusRow[]>([]);
  const [focusLessonId, setFocusLessonId] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const studentById = useMemo(
    () => new Map(students.map((student) => [student.user_id, student])),
    [students],
  );

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    getMyActiveLiveSessions(client)
      .then((rows) => {
        if (cancelled) return;
        setSession(
          rows.find((row) => row.role === "owner" && row.classroom_id === classroomId) ?? null,
        );
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [classroomId]);

  const upsertStatus = useCallback((row: ClassroomLiveStatusRow) => {
    setStatuses((current) => {
      const index = current.findIndex((item) => item.user_id === row.user_id);
      if (index === -1) return [...current, row];
      const next = [...current];
      next[index] = row;
      return next;
    });
  }, []);

  useEffect(() => {
    if (!session) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    const loadStatuses = () => {
      listLiveStatuses(session.session_id, client)
        .then((rows) => {
          if (!cancelled) setStatuses(rows);
        })
        .catch(() => undefined);
    };
    loadStatuses();

    const buildChannel = () => client
      .channel(classroomLiveTopic(classroomId), { config: { private: true } })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "classroom_live_status",
          filter: `session_id=eq.${session.session_id}`,
        },
        (payload) => {
          const row = payload.new as ClassroomLiveStatusRow | null;
          if (row && row.user_id) upsertStatus(row);
        },
      );
    const closeChannel = openResilientChannel(client, buildChannel, {
      onResume: loadStatuses,
    });

    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      closeChannel();
    };
  }, [session, classroomId, upsertStatus]);

  async function handleStart() {
    const client = getSupabaseClient();
    if (!client) return;
    setBusy(true);
    try {
      await startClassroomLiveSession(classroomId, focusLessonId || null, client);
      const rows = await getMyActiveLiveSessions(client);
      setStatuses([]);
      setSession(
        rows.find((row) => row.role === "owner" && row.classroom_id === classroomId) ?? null,
      );
      emitAppToast({
        tone: "success",
        title: t("classroom.live.started"),
        detail: t("classroom.live.startedDetail"),
      });
    } catch (error) {
      errorToast(t("classroom.live.title"), error);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnd() {
    const client = getSupabaseClient();
    if (!client || !session) return;
    setBusy(true);
    try {
      await endClassroomLiveSession(session.session_id, client);
      setSession(null);
      setStatuses([]);
      setSelectedUserId(null);
    } catch (error) {
      errorToast(t("classroom.live.title"), error);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendNote(userId: string) {
    const client = getSupabaseClient();
    if (!client || !session || !note.trim()) return;
    setBusy(true);
    try {
      await sendClassroomLiveNote(session.session_id, userId, note, client);
      setNote("");
      emitAppToast({
        tone: "success",
        title: t("classroom.live.noteSent"),
        detail: t("classroom.live.noteSentDetail"),
      });
    } catch (error) {
      errorToast(t("classroom.live.title"), error);
    } finally {
      setBusy(false);
    }
  }

  if (!checked) return null;

  const sorted = sortLiveStatuses(statuses, now);
  const counts = sorted.reduce(
    (acc, row) => {
      const state = deriveLiveBoardState(row, now);
      if (state === "help") acc.help += 1;
      if (state === "failing") acc.failing += 1;
      if (state === "passed") acc.passed += 1;
      return acc;
    },
    { help: 0, failing: 0, passed: 0 },
  );
  const selected = sorted.find((row) => row.user_id === selectedUserId) ?? null;
  const selectedStudent = selected ? studentById.get(selected.user_id) : undefined;

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            {session ? (
              <span aria-hidden="true" className="relative flex size-2">
                <span className="absolute inline-flex size-full rounded-full bg-[var(--status-error)] opacity-60 motion-safe:animate-ping" />
                <span className="relative inline-flex size-2 rounded-full bg-[var(--status-error)]" />
              </span>
            ) : null}
            {t("classroom.live.title")}
            {session?.lesson_title ? (
              <span className="font-normal text-[var(--text-secondary)]">· {session.lesson_title}</span>
            ) : null}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {session
              ? t("classroom.live.summary", counts)
              : t("classroom.live.idleHint")}
          </p>
        </div>
        {session ? (
          <button type="button" disabled={busy} onClick={() => void handleEnd()} className={BUTTON_GHOST}>
            {t("classroom.live.end")}
          </button>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            {lessons.length > 0 ? (
              <label className="space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                {t("classroom.live.lessonOptional")}
                <select
                  value={focusLessonId}
                  onChange={(event) => setFocusLessonId(event.target.value)}
                  className="block min-h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="">{t("classroom.live.anyLesson")}</option>
                  {lessons.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button type="button" disabled={busy} onClick={() => void handleStart()} className={BUTTON_PRIMARY}>
              {t("classroom.live.start")}
            </button>
          </div>
        )}
      </div>

      {session ? (
        sorted.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">{t("classroom.live.waiting")}</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <ul className="space-y-1.5" aria-label={t("classroom.live.title")}>
              {sorted.map((row) => {
                const state = deriveLiveBoardState(row, now);
                const student = studentById.get(row.user_id);
                const isSelected = row.user_id === selectedUserId;
                return (
                  <li key={row.user_id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUserId(row.user_id);
                        setNote("");
                      }}
                      aria-current={isSelected ? "true" : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-[var(--text-primary)]">
                          {student?.full_name || student?.username || row.user_id.slice(0, 8)}
                        </span>
                        <span className="block font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          {t("classroom.live.tests", {
                            passed: row.passed_cases,
                            total: row.total_cases,
                          })}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${STATE_TONE[state]}`}
                      >
                        {t(`classroom.live.state.${state}` as TranslationKey)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {selected ? (
              <div className="min-w-0 space-y-2">
                {selected.help_requested && selected.help_message ? (
                  <p className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
                    {t("classroom.live.helpMessage", { message: selected.help_message })}
                  </p>
                ) : null}
                {selected.code_snapshot === null ? (
                  <p className="rounded-md border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center text-xs text-[var(--text-muted)]">
                    {selected.activity === "idle"
                      ? t("classroom.live.noCode")
                      : t("classroom.live.codeHidden")}
                  </p>
                ) : (
                  <pre className="max-h-72 overflow-auto rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                    {selected.code_snapshot || " "}
                  </pre>
                )}
                {selected.teacher_note ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t("classroom.live.lastNote", { note: selected.teacher_note })}
                  </p>
                ) : null}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={note}
                    maxLength={LIVE_NOTE_MAX}
                    onChange={(event) => setNote(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleSendNote(selected.user_id);
                      }
                    }}
                    placeholder={t("classroom.live.notePlaceholder", {
                      username: selectedStudent?.username ?? "",
                    })}
                    aria-label={t("classroom.live.notePlaceholder", {
                      username: selectedStudent?.username ?? "",
                    })}
                    className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !note.trim()}
                    onClick={() => void handleSendNote(selected.user_id)}
                    className={BUTTON_PRIMARY}
                  >
                    {t("classroom.live.sendNote")}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}

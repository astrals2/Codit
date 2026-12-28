"use client";

import Link from "next/link";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { SkeletonList } from "@/components/ui/skeleton";
import { useCallback, useEffect, useState } from "react";
import { ClassroomLessonsPanel } from "@/components/classroom/classroom-lessons-panel";
import { ClassroomWeeklySummaryCard } from "@/components/classroom/classroom-weekly-summary-card";
import { LiveQuizClassroomEntry } from "@/components/live-quiz/live-quiz-classroom-entry";
import { LiveQuizJoinCard } from "@/components/live-quiz/live-quiz-join-card";
import { ClassroomsVisitorPage } from "@/components/classroom/classrooms-visitor-page";
import { ClassroomLiveBoard } from "@/components/classroom/classroom-live-board";
import { AttemptReplayDialog } from "@/components/learning/attempt-replay-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { emitAppToast } from "@/lib/app-toast";
import { saveFile } from "@/modules/downloads/download-manager";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import {
  buildProgressCsv,
  computeProgressPercent,
  describeDueDate,
  type ClassroomAssignment,
  type ClassroomProgressRow,
  type ClassroomSummary,
} from "@/modules/classroom/classroom-schemas";
import {
  assignTrackToClassroom,
  createClassroom,
  deleteClassroom,
  getClassroomProgress,
  joinClassroom,
  leaveClassroom,
  listClassroomAssignments,
  listMyClassrooms,
  listReplayConsents,
  removeClassroomMember,
  setClassroomReplayConsent,
  unassignTrackFromClassroom,
} from "@/modules/classroom/classroom-service";
import type { ClassroomLesson } from "@/modules/classroom/classroom-lesson-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface TrackOption {
  id: string;
  title: string;
}

type PendingConfirm =
  | { kind: "delete" }
  | { kind: "leave" }
  | { kind: "remove"; userId: string; username: string };

const INPUT_CLASS =
  "min-h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none";
const PRIMARY_BUTTON =
  "min-h-9 rounded-md bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] disabled:opacity-50";
const GHOST_BUTTON =
  "min-h-9 rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] disabled:opacity-50";

/** Esperando o primeiro aluno entrar com o código, a lista confere mais vezes. */
const ROSTER_WAITING_MS = 6_000;
const ROSTER_REFRESH_MS = 25_000;

const DUE_TONE: Record<string, string> = {
  overdue: "text-[var(--status-error)]",
  today: "text-[var(--status-warning)]",
  soon: "text-[var(--status-warning)]",
  later: "text-[var(--text-muted)]",
};

function toastError(title: string, error: unknown) {
  emitAppToast({
    tone: "error",
    title,
    detail: error instanceof Error ? error.message : title,
  });
}

function downloadText(fileName: string, content: string, mime: string) {
  void saveFile(fileName, new Blob([content], { type: mime })).catch((error) =>
    toastError(translateForScreen("classrooms.couldNotExportTheFile"), error),
  );
}

export function ClassroomsWorkspace() {
  const { user, isLoading } = useAuth();
  const { t, formatDate } = useI18n();
  const [classrooms, setClassrooms] = useState<ClassroomSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [tracks, setTracks] = useState<TrackOption[]>([]);
  const [assignments, setAssignments] = useState<ClassroomAssignment[]>([]);
  const [progress, setProgress] = useState<ClassroomProgressRow[]>([]);
  const [assignTrackId, setAssignTrackId] = useState("");
  const [assignDue, setAssignDue] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
    null,
  );
  const [classroomLessons, setClassroomLessons] = useState<ClassroomLesson[]>([]);
  const [replayConsents, setReplayConsents] = useState<Map<string, boolean>>(
    () => new Map(),
  );
  const [replayTarget, setReplayTarget] = useState<{
    userId: string;
    username: string;
  } | null>(null);

  const selected = classrooms.find((item) => item.id === selectedId) ?? null;
  const userId = user?.id ?? null;
  const toastTitle = t("classroom.title");

  const loadClassrooms = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) {
      setLoading(false);
      return;
    }
    try {
      setClassrooms(await listMyClassrooms(client));
      setLoadFailed(false);
    } catch (error) {
      setLoadFailed(true);
      toastError(toastTitle, error);
    } finally {
      setLoading(false);
    }
  }, [toastTitle]);

  const loadDetail = useCallback(
    async (classroom: Pick<ClassroomSummary, "id" | "role">) => {
      const client = getSupabaseClient();
      if (!client) return;
      try {
        const [assignmentRows, progressRows, trackRows, consentRows] = await Promise.all([
          listClassroomAssignments(classroom.id, client),
          classroom.role === "owner"
            ? getClassroomProgress(classroom.id, client)
            : Promise.resolve([]),
          client
            .from("tracks")
            .select("id, title")
            .eq("is_published", true)
            // Trilhas privadas de outras turmas não podem ser atribuídas aqui.
            .or(`classroom_id.is.null,classroom_id.eq.${classroom.id}`)
            .order("order_index", { ascending: true }),
          listReplayConsents(classroom.id, client).catch(
            () => new Map<string, boolean>(),
          ),
        ]);
        setAssignments(assignmentRows);
        setProgress(progressRows);
        setTracks((trackRows.data ?? []) as TrackOption[]);
        setReplayConsents(consentRows);
      } catch (error) {
        toastError(toastTitle, error);
      }
    },
    [toastTitle],
  );

  useEffect(() => {
    if (!userId) return;
    const timer = window.setTimeout(() => void loadClassrooms(), 0);
    return () => window.clearTimeout(timer);
  }, [userId, loadClassrooms]);

  // Recarrega ao trocar de turma, não a cada atualização da lista.
  const detailId = selected?.id ?? null;
  const selectedRole = selected?.role ?? null;
  useEffect(() => {
    if (!detailId || !selectedRole) return;
    const timer = window.setTimeout(
      () => void loadDetail({ id: detailId, role: selectedRole }),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [detailId, selectedRole, loadDetail]);

  // O professor deixa a tela aberta durante a aula: alunos e progresso aparecem sozinhos.
  const isEmptyRoster = progress.length === 0;
  const refreshRoster = useCallback(async (classroomId: string) => {
    const client = getSupabaseClient();
    if (!client || document.visibilityState !== "visible") return;
    try {
      const rows = await getClassroomProgress(classroomId, client);
      setProgress(rows);
      setClassrooms((current) =>
        current.map((item) =>
          item.id === classroomId ? { ...item, member_count: rows.length } : item,
        ),
      );
    } catch {
      // Sem rede: fica o que já está na tela e a próxima rodada tenta de novo.
    }
  }, []);
  useEffect(() => {
    if (!detailId || selectedRole !== "owner") return;
    const refresh = () => void refreshRoster(detailId);
    const timer = window.setInterval(
      refresh,
      isEmptyRoster ? ROSTER_WAITING_MS : ROSTER_REFRESH_MS,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [detailId, selectedRole, isEmptyRoster, refreshRoster]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toastError(toastTitle, error);
    } finally {
      setBusy(false);
    }
  }

  function formatDay(isoDate: string) {
    return formatDate(new Date(`${isoDate.slice(0, 10)}T00:00:00`), {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  }

  function dueLabel(dueDate: string) {
    const { status, days } = describeDueDate(dueDate);
    if (status === "overdue") return t("classroom.dueOverdue");
    if (status === "today") return t("classroom.dueToday");
    if (status === "soon") return t("classroom.dueSoon", { days });
    return t("classroom.dueOn", { date: formatDay(dueDate) });
  }

  async function handleConfirm() {
    if (!selected || !pendingConfirm) return;
    const client = getSupabaseClient();
    if (!client) return;
    const action = pendingConfirm;
    await run(async () => {
      if (action.kind === "remove") {
        await removeClassroomMember(selected.id, action.userId, client);
        await Promise.all([loadClassrooms(), loadDetail(selected)]);
      } else {
        if (action.kind === "delete") {
          await deleteClassroom(selected.id, client);
        } else {
          await leaveClassroom(selected.id, client);
        }
        setSelectedId(null);
        await loadClassrooms();
      }
    });
    setPendingConfirm(null);
  }

  function handleExportCsv() {
    if (!selected) return;
    const csv = buildProgressCsv(progress, {
      username: t("classroom.csvUser"),
      name: t("classroom.csvName"),
      completed: t("classroom.csvCompleted"),
      total: t("classroom.csvTotal"),
      percent: t("classroom.csvPercent"),
      lastActivity: t("classroom.csvLast"),
    });
    const safeName = selected.name
      .normalize("NFD")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();
    downloadText(
      `turma-${safeName || "codit"}.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
  }

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      emitAppToast({
        tone: "success",
        title: toastTitle,
        detail: t("classroom.codeCopied"),
        durationMs: 2000,
      });
    } catch (error) {
      toastError(toastTitle, error);
    }
  }

  if (isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-8">
        <div className="h-32 animate-pulse rounded-lg bg-[var(--bg-elevated)]" />
      </main>
    );
  }

  if (!user) return <ClassroomsVisitorPage />;

  const trackTitle = (id: string) =>
    tracks.find((track) => track.id === id)?.title ?? t("classroom.track");

  const confirmCopy =
    pendingConfirm?.kind === "delete"
      ? {
          title: t("classroom.deleteTitle"),
          description: t("classroom.deleteDescription"),
          confirm: t("classroom.delete"),
        }
      : pendingConfirm?.kind === "leave"
        ? {
            title: t("classroom.leaveTitle"),
            description: t("classroom.leaveDescription"),
            confirm: t("classroom.leave"),
          }
        : pendingConfirm?.kind === "remove"
          ? {
              title: t("classroom.removeTitle", {
                username: pendingConfirm.username,
              }),
              description: t("classroom.removeDescription"),
              confirm: t("classroom.remove"),
            }
          : null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <h1 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
          {t("classroom.title")}
        </h1>
        <p className="mt-1 max-w-[70ch] text-sm text-[var(--text-secondary)]">
          {t("classroom.subtitle")}
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const client = getSupabaseClient();
              if (!client) return;
              const id = await createClassroom(newName, client);
              setNewName("");
              await loadClassrooms();
              setSelectedId(id);
            });
          }}
          className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        >
          <label
            htmlFor="classroom-name"
            className="text-xs font-medium text-[var(--text-secondary)]"
          >
            {t("classroom.newLabel")}
          </label>
          <div className="flex gap-2">
            <input
              id="classroom-name"
              className={`${INPUT_CLASS} min-w-0 flex-1`}
              value={newName}
              maxLength={80}
              onChange={(event) => setNewName(event.target.value)}
              placeholder={t("classroom.newPlaceholder")}
            />
            <button
              type="submit"
              disabled={busy || newName.trim().length < 2}
              className={PRIMARY_BUTTON}
            >
              {t("classroom.create")}
            </button>
          </div>
        </form>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const client = getSupabaseClient();
              if (!client) return;
              const id = await joinClassroom(joinCode, client);
              setJoinCode("");
              await loadClassrooms();
              setSelectedId(id);
            });
          }}
          className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        >
          <label
            htmlFor="classroom-code"
            className="text-xs font-medium text-[var(--text-secondary)]"
          >
            {t("classroom.joinLabel")}
          </label>
          <div className="flex gap-2">
            <input
              id="classroom-code"
              className={`${INPUT_CLASS} min-w-0 flex-1 font-mono uppercase`}
              value={joinCode}
              maxLength={8}
              autoComplete="off"
              onChange={(event) => setJoinCode(event.target.value)}
              placeholder="AB12CD34"
            />
            <button
              type="submit"
              disabled={busy || joinCode.trim().length !== 8}
              className={PRIMARY_BUTTON}
            >
              {t("classroom.join")}
            </button>
          </div>
        </form>
      </div>

      <LiveQuizJoinCard compact />

      {loading ? (
        <SkeletonList count={2} compact label={t("classroom.loading")} />
      ) : classrooms.length === 0 ? (
        loadFailed ? (
          <EmptyStateCard
            title={t("classroom.loadFailed")}
            description={t("classroom.loadFailedDetail")}
            action={{
              label: t("common.retry"),
              onClick: () => {
                setLoading(true);
                void loadClassrooms();
              },
            }}
          />
        ) : (
          <EmptyStateCard
            title={t("classroom.empty")}
            description={t("classroom.emptyDetail")}
          />
        )
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {classrooms.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={item.id === selectedId}
                onClick={() => setSelectedId(item.id)}
                className={`w-full rounded-lg border p-3 text-left ${
                  item.id === selectedId
                    ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="block text-sm font-medium text-[var(--text-primary)]">
                  {item.name}
                </span>
                <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                  {item.role === "owner"
                    ? t("classroom.roleOwner")
                    : t("classroom.roleMember", {
                        owner: item.owner_username,
                      })}{" "}
                  · {t("classroom.memberCount", { count: item.member_count })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected ? (
        <section
          aria-labelledby="classroom-detail-title"
          className="space-y-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="classroom-detail-title"
              className="font-display text-lg font-semibold text-[var(--text-primary)]"
            >
              {selected.name}
            </h2>
            {selected.role === "owner" && selected.invite_code ? (
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-[var(--border-subtle)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]">
                  {t("classroom.code", { code: selected.invite_code })}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyCode(selected.invite_code ?? "")
                  }
                  className={GHOST_BUTTON}
                >
                  {t("classroom.copyCode")}
                </button>
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {t("classroom.assignedTitle")}
            </h3>
            {assignments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("classroom.noAssignments")}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {assignments.map((assignment) => (
                  <li
                    key={assignment.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 truncate text-[var(--text-primary)]">
                      {trackTitle(assignment.track_id)}
                      {assignment.due_date ? (
                        <span
                          className={`ml-2 font-mono text-[11px] ${
                            DUE_TONE[
                              describeDueDate(assignment.due_date).status
                            ]
                          }`}
                        >
                          {dueLabel(assignment.due_date)}
                        </span>
                      ) : null}
                    </span>
                    {selected.role === "owner" ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const client = getSupabaseClient();
                            if (!client) return;
                            await unassignTrackFromClassroom(
                              selected.id,
                              assignment.track_id,
                              client,
                            );
                            await loadDetail(selected);
                          })
                        }
                        className="shrink-0 text-xs text-[var(--text-muted)] hover:text-[var(--status-error)] hover:underline"
                      >
                        {t("classroom.remove")}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {selected.role === "member" && assignments.length > 0 ? (
              <Link
                href="/trilhas"
                className="inline-block text-xs font-medium text-[var(--accent-primary)] hover:underline"
              >
                {t("classroom.goToTracks")}
              </Link>
            ) : null}
          </div>

          {selected.role === "member" && userId ? (
            <div className="space-y-1.5 rounded-md border border-[var(--border-subtle)] p-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={replayConsents.get(userId) === true}
                  disabled={busy}
                  onChange={(event) => {
                    const consent = event.target.checked;
                    void run(async () => {
                      const client = getSupabaseClient();
                      if (!client) return;
                      await setClassroomReplayConsent(selected.id, consent, client);
                      setReplayConsents((current) => new Map(current).set(userId, consent));
                    });
                  }}
                  className="size-4 accent-[var(--accent-primary)]"
                />
                {t("classroom.replay.consentLabel")}
              </label>
              <p className="max-w-[65ch] text-xs leading-relaxed text-[var(--text-secondary)]">
                {t("classroom.replay.consentHint")}
              </p>
            </div>
          ) : null}

          {selected.role === "owner" ? (
            <>
              <ClassroomWeeklySummaryCard classroomId={selected.id} />
              <LiveQuizClassroomEntry classroomId={selected.id} />
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  {t("classroom.track")}
                  <select
                    className={`${INPUT_CLASS} block`}
                    value={assignTrackId}
                    onChange={(event) => setAssignTrackId(event.target.value)}
                  >
                    <option value="">{t("classroom.choose")}</option>
                    {tracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  {t("classroom.dueOptional")}
                  <input
                    type="date"
                    className={`${INPUT_CLASS} block`}
                    value={assignDue}
                    onChange={(event) => setAssignDue(event.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !assignTrackId}
                  onClick={() =>
                    void run(async () => {
                      const client = getSupabaseClient();
                      if (!client) return;
                      await assignTrackToClassroom(
                        selected.id,
                        assignTrackId,
                        assignDue || null,
                        client,
                      );
                      setAssignTrackId("");
                      setAssignDue("");
                      await loadDetail(selected);
                    })
                  }
                  className={PRIMARY_BUTTON}
                >
                  {t("classroom.assign")}
                </button>
              </div>

              <ClassroomLessonsPanel
                key={`lessons-${selected.id}`}
                classroomId={selected.id}
                onLessonsChange={setClassroomLessons}
              />

              <ClassroomLiveBoard
                key={`live-${selected.id}`}
                classroomId={selected.id}
                students={progress}
                onUnknownStudent={refreshRoster}
                lessons={classroomLessons.map((lesson) => ({
                  id: lesson.id,
                  title: lesson.title,
                }))}
              />

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {t("classroom.progressTitle")}
                  </h3>
                  {progress.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className={GHOST_BUTTON}
                    >
                      {t("classroom.exportCsv")}
                    </button>
                  ) : null}
                </div>
                {progress.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("classroom.noStudents")}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {[...progress]
                      .sort(
                        (a, b) =>
                          computeProgressPercent(b) - computeProgressPercent(a),
                      )
                      .map((row) => {
                        const percent = computeProgressPercent(row);
                        return (
                          <li
                            key={row.user_id}
                            className="space-y-1 rounded-md border border-[var(--border-subtle)] px-3 py-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-sm">
                              <span className="min-w-0 truncate text-[var(--text-primary)]">
                                {row.full_name || row.username}{" "}
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                  @{row.username}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-3">
                                {replayConsents.get(row.user_id) ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReplayTarget({
                                        userId: row.user_id,
                                        username: row.username,
                                      })
                                    }
                                    className="text-xs text-[var(--accent-primary)] hover:underline"
                                  >
                                    {t("classroom.replay.view")}
                                  </button>
                                ) : (
                                  <span className="hidden font-mono text-[11px] text-[var(--text-muted)] sm:inline">
                                    {t("classroom.replay.noConsent")}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setPendingConfirm({
                                      kind: "remove",
                                      userId: row.user_id,
                                      username: row.username,
                                    })
                                  }
                                  className="text-xs text-[var(--text-muted)] hover:text-[var(--status-error)] hover:underline"
                                >
                                  {t("classroom.remove")}
                                </button>
                              </span>
                            </div>
                            <div
                              role="progressbar"
                              aria-label={t("classroom.progressOf", {
                                username: row.username,
                              })}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={percent}
                              className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
                            >
                              <div
                                className="h-full bg-[var(--accent-primary)]"
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                            <p className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                              {t("classroom.lessonsCount", {
                                done: row.completed_lessons,
                                total: row.total_lessons,
                              })}
                              {row.last_activity
                                ? ` · ${t("classroom.lastActivity", {
                                    date: formatDay(row.last_activity),
                                  })}`
                                : ""}
                            </p>
                          </li>
                        );
                      })}
                  </ul>
                )}
              </div>
            </>
          ) : null}

          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setPendingConfirm({
                  kind: selected.role === "owner" ? "delete" : "leave",
                })
              }
              className={GHOST_BUTTON}
            >
              {selected.role === "owner"
                ? t("classroom.delete")
                : t("classroom.leave")}
            </button>
          </div>
        </section>
      ) : null}

      {replayTarget ? (
        <AttemptReplayDialog
          open
          onClose={() => setReplayTarget(null)}
          userId={replayTarget.userId}
          lessonId={null}
          title={t("classroom.replay.dialogTitle", {
            username: replayTarget.username,
          })}
        />
      ) : null}

      <ConfirmDialog
        open={confirmCopy !== null}
        title={confirmCopy?.title ?? ""}
        description={confirmCopy?.description ?? ""}
        confirmLabel={confirmCopy?.confirm ?? ""}
        cancelLabel={t("classroom.cancel")}
        destructive
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />
    </main>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  archiveClassroomLesson,
  classroomLessonDraftSchema,
  draftFromClassroomLesson,
  emptyClassroomLessonDraft,
  listClassroomLessons,
  requestGeneratedExercise,
  saveClassroomLesson,
  verifyClassroomLessonDraft,
  type ClassroomLesson,
  type ClassroomLessonDraft,
  type ClassroomLessonLanguage,
  type ClassroomLessonLevel,
  type DraftVerification,
} from "@/modules/classroom/classroom-lesson-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { runLessonForLanguage } from "@/modules/learning/lesson-language-runner";

const INPUT =
  "block w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none";
const CODE_INPUT = `${INPUT} font-mono text-xs leading-relaxed`;
const LABEL = "space-y-1 text-xs font-medium text-[var(--text-secondary)]";
const BUTTON_PRIMARY =
  "min-h-9 rounded-md bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-50";
const BUTTON_GHOST =
  "min-h-9 rounded-md border border-[var(--border-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50";

const LEVELS: ClassroomLessonLevel[] = ["beginner", "intermediate", "advanced"];

interface EditorFields {
  draft: ClassroomLessonDraft;
  testsText: string;
  hintsText: string;
  conceptsText: string;
}

function toFields(draft: ClassroomLessonDraft): EditorFields {
  return {
    draft,
    testsText: JSON.stringify(draft.test_cases, null, 2),
    hintsText: draft.hints.length > 0 ? JSON.stringify(draft.hints, null, 2) : "",
    conceptsText: draft.concepts.join(", "),
  };
}

function errorToast(title: string, error: unknown) {
  emitAppToast({
    tone: "error",
    title,
    detail: error instanceof Error ? error.message : title,
  });
}

function LessonEditorDialog({
  classroomId,
  editing,
  onClose,
  onSaved,
}: {
  classroomId: string;
  editing: ClassroomLesson | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fields, setFields] = useState<EditorFields>(() =>
    toFields(editing ? draftFromClassroomLesson(editing) : emptyClassroomLessonDraft()),
  );
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verification, setVerification] = useState<{
    key: string;
    result: DraftVerification;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useDialogA11y({ open: true, containerRef, onClose });

  const { draft } = fields;
  const setDraft = (patch: Partial<ClassroomLessonDraft>) =>
    setFields((current) => ({ ...current, draft: { ...current.draft, ...patch } }));

  /** Junta os campos de texto (JSON e conceitos) num rascunho validado. */
  function buildDraft(): ClassroomLessonDraft | null {
    let testCases: unknown;
    let hints: unknown = [];
    try {
      testCases = JSON.parse(fields.testsText || "[]");
    } catch {
      setFormError(t("classroom.lessons.invalidJson", { field: t("classroom.lessons.fieldTests") }));
      return null;
    }
    try {
      hints = fields.hintsText.trim() ? JSON.parse(fields.hintsText) : [];
    } catch {
      setFormError(t("classroom.lessons.invalidJson", { field: t("classroom.lessons.fieldHints") }));
      return null;
    }
    const parsed = classroomLessonDraftSchema.safeParse({
      ...draft,
      test_cases: testCases,
      hints,
      concepts: fields.conceptsText
        .split(",")
        .map((item) => item.trim().toLowerCase().replace(/\s+/g, "-"))
        .filter(Boolean),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFormError(
        issue ? `${issue.path.join(".") || "rascunho"}: ${issue.message}` : t("classroomLessons.invalidDraft"),
      );
      return null;
    }
    setFormError(null);
    return parsed.data;
  }

  async function handleGenerate() {
    const client = getSupabaseClient();
    if (!client || topic.trim().length < 3) return;
    setGenerating(true);
    setFormError(null);
    try {
      const generated = await requestGeneratedExercise(
        { topic, language: draft.language, level: draft.difficulty, notes },
        client,
      );
      setFields(toFields(generated));
      setVerification(null);
      emitAppToast({
        tone: "success",
        title: t("classroom.lessons.aiReady"),
        detail: t("classroom.lessons.aiReadyDetail"),
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setGenerating(false);
    }
  }

  async function handleVerify() {
    const value = buildDraft();
    if (!value) return;
    setVerifying(true);
    try {
      const result = await verifyClassroomLessonDraft(value, (language, code, cases) =>
        runLessonForLanguage(language, code, cases),
      );
      setVerification({ key: JSON.stringify(value), result });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setVerifying(false);
    }
  }

  async function handleSave() {
    const value = buildDraft();
    const client = getSupabaseClient();
    if (!value || !client) return;
    if (!verification?.result.ok || verification.key !== JSON.stringify(value)) {
      setFormError(t("classroom.lessons.verifyFirst"));
      return;
    }
    setSaving(true);
    try {
      await saveClassroomLesson(classroomId, editing?.id ?? null, value, client);
      emitAppToast({
        tone: "success",
        title: t("classroom.lessons.saved"),
        detail: t("classroom.lessons.savedDetail"),
      });
      onSaved();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }

  const result = verification?.result ?? null;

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
        aria-labelledby="classroom-lesson-editor-title"
        className="w-full max-w-3xl overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-12px_rgb(0_0_0/0.45)]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          <h2
            id="classroom-lesson-editor-title"
            className="text-sm font-semibold text-[var(--text-primary)]"
          >
            {editing ? t("classroom.lessons.dialogEdit") : t("classroom.lessons.dialogNew")}
          </h2>
          <button type="button" onClick={onClose} className={BUTTON_GHOST}>
            {t("classroom.cancel")}
          </button>
        </div>

        <div className="space-y-5 p-4">
          {!editing ? (
            <div className="space-y-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {t("classroom.lessons.aiTitle")}
              </h3>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                <label className={LABEL}>
                  {t("classroom.lessons.aiTopic")}
                  <input
                    value={topic}
                    maxLength={160}
                    onChange={(event) => setTopic(event.target.value)}
                    placeholder={t("classroom.lessons.aiTopicPlaceholder")}
                    className={INPUT}
                  />
                </label>
                <label className={LABEL}>
                  {t("classroom.lessons.fieldLanguage")}
                  <select
                    value={draft.language}
                    onChange={(event) =>
                      setDraft({ language: event.target.value as ClassroomLessonLanguage })
                    }
                    className={INPUT}
                  >
                    <option value="javascript">JavaScript</option>
                    <option value="python">Python</option>
                  </select>
                </label>
                <label className={LABEL}>
                  {t("classroom.lessons.level")}
                  <select
                    value={draft.difficulty}
                    onChange={(event) =>
                      setDraft({ difficulty: event.target.value as ClassroomLessonLevel })
                    }
                    className={INPUT}
                  >
                    {LEVELS.map((level) => (
                      <option key={level} value={level}>
                        {t(`classroom.lessons.level.${level}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className={LABEL}>
                {t("classroom.lessons.aiNotes")}
                <input
                  value={notes}
                  maxLength={400}
                  onChange={(event) => setNotes(event.target.value)}
                  className={INPUT}
                />
              </label>
              <button
                type="button"
                disabled={generating || topic.trim().length < 3}
                onClick={() => void handleGenerate()}
                className={BUTTON_GHOST}
              >
                {generating ? t("classroom.lessons.aiGenerating") : t("classroom.lessons.aiGenerate")}
              </button>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              {t("classroom.lessons.fieldTitle")}
              <input
                value={draft.title}
                maxLength={120}
                onChange={(event) => setDraft({ title: event.target.value })}
                className={INPUT}
              />
            </label>
            <label className={LABEL}>
              {t("classroom.lessons.fieldSummary")}
              <input
                value={draft.summary}
                maxLength={300}
                onChange={(event) => setDraft({ summary: event.target.value })}
                className={INPUT}
              />
            </label>
          </div>

          <label className={LABEL}>
            {t("classroom.lessons.fieldStatement")}
            <textarea
              value={draft.content_md}
              rows={6}
              onChange={(event) => setDraft({ content_md: event.target.value })}
              className={CODE_INPUT}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              {t("classroom.lessons.fieldStarter")}
              <textarea
                value={draft.starter_code}
                rows={7}
                spellCheck={false}
                onChange={(event) => setDraft({ starter_code: event.target.value })}
                className={CODE_INPUT}
              />
            </label>
            <label className={LABEL}>
              {t("classroom.lessons.fieldSolution")}
              <textarea
                value={draft.solution_code}
                rows={7}
                spellCheck={false}
                onChange={(event) => setDraft({ solution_code: event.target.value })}
                className={CODE_INPUT}
              />
            </label>
          </div>

          <label className={LABEL}>
            {t("classroom.lessons.fieldTests")}
            <textarea
              value={fields.testsText}
              rows={7}
              spellCheck={false}
              onChange={(event) =>
                setFields((current) => ({ ...current, testsText: event.target.value }))
              }
              aria-describedby="classroom-lesson-tests-help"
              className={CODE_INPUT}
            />
            <span id="classroom-lesson-tests-help" className="block font-normal text-[var(--text-muted)]">
              {t("classroom.lessons.fieldTestsHelp")}
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              {t("classroom.lessons.fieldHints")}
              <textarea
                value={fields.hintsText}
                rows={4}
                spellCheck={false}
                onChange={(event) =>
                  setFields((current) => ({ ...current, hintsText: event.target.value }))
                }
                className={CODE_INPUT}
              />
            </label>
            <label className={LABEL}>
              {t("classroom.lessons.fieldConcepts")}
              <input
                value={fields.conceptsText}
                onChange={(event) =>
                  setFields((current) => ({ ...current, conceptsText: event.target.value }))
                }
                placeholder={t("classroomLessons.loopsLists")}
                className={INPUT}
              />
            </label>
          </div>

          {formError ? (
            <p role="alert" className="text-xs text-[var(--status-error)]">
              {formError}
            </p>
          ) : null}

          {result ? (
            <div
              role="status"
              className={`space-y-1 rounded-md border px-3 py-2 text-xs ${
                result.ok
                  ? "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--text-primary)]"
                  : "border-[var(--status-error)]/40 bg-[var(--status-error)]/10 text-[var(--text-primary)]"
              }`}
            >
              <p className="font-medium">
                {result.ok
                  ? t("classroom.lessons.verifyOk", {
                      passed: result.solutionPassed,
                      total: result.total,
                    })
                  : result.failingCases.length > 0
                    ? t("classroom.lessons.verifyFailed", { count: result.failingCases.length })
                    : t("classroom.lessons.verifyStarterSolves")}
              </p>
              {result.failingCases.length > 0 ? (
                <ul className="space-y-0.5 font-mono text-[11px] text-[var(--status-error)]">
                  {result.failingCases.map((item) => (
                    <li key={item.label}>
                      {item.label}: {item.detail}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-4 py-3">
          <button
            type="button"
            disabled={verifying || saving}
            onClick={() => void handleVerify()}
            className={BUTTON_GHOST}
          >
            {verifying ? t("classroom.lessons.verifying") : t("classroom.lessons.verify")}
          </button>
          <button
            type="button"
            disabled={saving || verifying || !result?.ok}
            onClick={() => void handleSave()}
            className={BUTTON_PRIMARY}
          >
            {saving ? t("classroom.lessons.saving") : t("classroom.lessons.save")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Lista e criação de exercícios próprios da turma (dono da turma). */
export function ClassroomLessonsPanel({
  classroomId,
  onLessonsChange,
}: {
  classroomId: string;
  onLessonsChange?: (lessons: ClassroomLesson[]) => void;
}) {
  const { t } = useI18n();
  const [lessons, setLessons] = useState<ClassroomLesson[]>([]);
  const [editor, setEditor] = useState<{ editing: ClassroomLesson | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    try {
      const rows = await listClassroomLessons(classroomId, client);
      setLessons(rows);
      onLessonsChange?.(rows);
    } catch {
      // Sem a migração aplicada o painel fica vazio.
    }
  }, [classroomId, onLessonsChange]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);

  async function handleArchive(lesson: ClassroomLesson) {
    const client = getSupabaseClient();
    if (!client) return;
    setBusyId(lesson.id);
    try {
      await archiveClassroomLesson(lesson.id, client);
      emitAppToast({
        tone: "success",
        title: t("classroom.lessons.archived"),
        detail: t("classroom.lessons.archivedDetail"),
      });
      await reload();
    } catch (error) {
      errorToast(t("classroom.lessons.title"), error);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {t("classroom.lessons.title")}
          </h3>
          <p className="max-w-[65ch] text-xs text-[var(--text-secondary)]">
            {t("classroom.lessons.hint")}
          </p>
        </div>
        <button type="button" onClick={() => setEditor({ editing: null })} className={BUTTON_PRIMARY}>
          {t("classroom.lessons.new")}
        </button>
      </div>

      {lessons.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">{t("classroom.lessons.empty")}</p>
      ) : (
        <ul className="space-y-1.5">
          {lessons.map((lesson) => (
            <li
              key={lesson.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate text-[var(--text-primary)]">
                {lesson.title}
                <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
                  {lesson.language === "python" ? "Python" : "JavaScript"} ·{" "}
                  {lesson.test_cases.length} testes
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-3 text-xs">
                <Link
                  href={`/trilhas/licao?slug=${encodeURIComponent(lesson.slug)}`}
                  className="text-[var(--accent-primary)] hover:underline"
                >
                  {t("classroom.lessons.open")}
                </Link>
                <button
                  type="button"
                  onClick={() => setEditor({ editing: lesson })}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                >
                  {t("classroom.lessons.edit")}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handleArchive(lesson)}
                  className="text-[var(--text-muted)] hover:text-[var(--status-error)] hover:underline disabled:opacity-50"
                >
                  {t("classroom.lessons.archive")}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {editor ? (
        <LessonEditorDialog
          classroomId={classroomId}
          editing={editor.editing}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}

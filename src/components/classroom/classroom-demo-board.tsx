"use client";

import { useState } from "react";
import { LIVE_STATE_TONE } from "@/components/classroom/live-state-tone";
import { Button } from "@/components/ui/button";
import { LIVE_NOTE_MAX } from "@/modules/classroom/classroom-live-service";
import { DEMO_CLASSROOM, DEMO_CLASSROOM_CASES } from "@/modules/demo/demo-classroom";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Painel da aula ao vivo com alunos inventados: nada é lido nem enviado. */
export function ClassroomDemoBoard() {
  const { t, locale } = useI18n();
  const classroom = DEMO_CLASSROOM[locale];
  const [selectedUsername, setSelectedUsername] = useState("bia");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const selected =
    classroom.students.find((item) => item.username === selectedUsername) ??
    classroom.students[0]!;
  const draft = drafts[selected.username] ?? "";
  const note = notes[selected.username];
  const count = (state: string) =>
    classroom.students.filter((item) => item.state === state).length;

  function sendNote() {
    if (!draft.trim()) return;
    setNotes((current) => ({ ...current, [selected.username]: draft.trim() }));
    setDrafts((current) => ({ ...current, [selected.username]: "" }));
  }

  return (
    <section
      aria-labelledby="classroom-demo-title"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <p className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm text-[var(--text-primary)] sm:px-5">
        {t("classroom.demo.notice")}
      </p>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="space-y-0.5">
          <h2
            id="classroom-demo-title"
            className="text-base font-semibold text-[var(--text-primary)]"
          >
            {t("classroom.live.title")}
            <span className="font-normal text-[var(--text-secondary)]"> · {classroom.lesson}</span>
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {t("classroom.live.summary", {
              help: count("help"),
              failing: count("failing"),
              passed: count("passed"),
            })}
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <ul className="space-y-2" aria-label={t("classroom.demo.students")}>
            {classroom.students.map((student) => {
              const isSelected = student.username === selected.username;
              return (
                <li key={student.username}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedUsername(student.username)}
                    className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-[var(--text-primary)]">
                        {student.name}
                      </span>
                      <span className="block font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {t("classroom.live.tests", {
                          passed: student.passed,
                          total: DEMO_CLASSROOM_CASES.length,
                        })}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-medium ${LIVE_STATE_TONE[student.state]}`}
                    >
                      {t(`classroom.live.state.${student.state}` as TranslationKey)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="min-w-0 space-y-3">
            {selected.helpMessage ? (
              <p className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-3 py-2 text-sm text-[var(--text-primary)]">
                {t("classroom.live.helpMessage", { message: selected.helpMessage })}
              </p>
            ) : null}
            {selected.code === null ? (
              <p className="rounded-md border border-dashed border-[var(--border-strong)] px-3 py-8 text-center text-sm text-[var(--text-secondary)]">
                {t("classroom.live.codeHidden")}
              </p>
            ) : (
              <pre
                tabIndex={0}
                aria-label={t("classroom.demo.codeOf", { name: selected.name })}
                className="overflow-auto rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] p-3 font-mono text-[13px] leading-relaxed text-[var(--text-primary)]"
              >
                {selected.code}
              </pre>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={draft}
                maxLength={LIVE_NOTE_MAX}
                onChange={(event) =>
                  setDrafts((current) => ({
                    ...current,
                    [selected.username]: event.target.value,
                  }))
                }
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  sendNote();
                }}
                placeholder={t("classroom.demo.notePlaceholder", { name: selected.name })}
                aria-label={t("classroom.demo.notePlaceholder", { name: selected.name })}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-base text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none sm:text-sm"
              />
              <Button size="lg" variant="secondary" onClick={sendNote} disabled={!draft.trim()}>
                {t("classroom.live.sendNote")}
              </Button>
            </div>
            <div aria-live="polite">
              {note ? (
                <div className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3 py-2.5">
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t("classroom.demo.studentSees", { name: selected.name })}
                  </p>
                  <p className="mt-0.5 text-sm break-words text-[var(--text-primary)]">{note}</p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

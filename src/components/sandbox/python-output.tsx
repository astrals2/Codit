"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PYODIDE_BOOTSTRAP_ERROR_MESSAGE } from "@/modules/sandbox/pyodide-runner";
import type { PythonSession } from "@/modules/sandbox/use-python-session";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Progresso, saída, pergunta do `input()` e erros de um programa em Python. */
export function PythonOutput({
  session,
  onRetry,
}: {
  session: PythonSession;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const { running, progress, output, result } = session;
  const isPreparing =
    running && progress !== null && progress.stage !== "running";

  return (
    <>
      {isPreparing ? (
        <div
          role="status"
          className="space-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2 text-[var(--text-primary)]">
            <span>{progress.label}</span>
            <span className="font-mono text-[11px] text-[var(--accent-primary)]">
              {progress.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="flex-1 space-y-3 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
        {output ? (
          <div>
            <p className="mb-1 font-sans text-[11px] text-[var(--text-secondary)]">
              {t("studio.mobile.output")}
            </p>
            <pre
              role="log"
              aria-label={t("pythonOutput.programOutput")}
              className="whitespace-pre-wrap break-words rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)]"
            >
              {output}
            </pre>
          </div>
        ) : null}

        {running ? (
          <p
            role="status"
            className="font-sans text-xs text-[var(--text-secondary)]"
          >
            {t("lesson.running")}
          </p>
        ) : !result ? (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 text-center font-sans">
            <p className="text-xs font-medium text-[var(--text-primary)]">
              {t("pythonOutput.theProgramOutputShowsUpHere")}
            </p>
            <p className="max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
              {t("pythonOutput.clickRunPythonIfTheCode")}
            </p>
          </div>
        ) : result.bootstrapError ? (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--text-primary)]"
          >
            <p className="font-sans text-xs font-semibold text-[var(--status-error)]">
              {PYODIDE_BOOTSTRAP_ERROR_MESSAGE}
            </p>
            {result.runtimeError &&
            result.runtimeError !== PYODIDE_BOOTSTRAP_ERROR_MESSAGE ? (
              <p className="text-[11px] text-[var(--text-secondary)]">
                {result.runtimeError}
              </p>
            ) : null}
            <Button size="sm" onClick={onRetry}>
              {t("lessonPlus.journal.retry")}
            </Button>
          </div>
        ) : result.timedOut ? (
          <p
            role="alert"
            className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3 font-sans text-[var(--text-primary)]"
          >
            {result.runtimeError}
          </p>
        ) : typeof result.question === "string" ? (
          <PythonAnswer
            key={session.answers}
            question={result.question}
            onAnswer={session.answer}
          />
        ) : result.stderr ? (
          <div>
            <p className="mb-1 font-sans text-[11px] text-[var(--status-error)]">
              {t("pythonOutput.errorsAndWarnings")}
            </p>
            <pre
              role="alert"
              className="whitespace-pre-wrap break-words rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--status-error)]"
            >
              {result.stderr}
            </pre>
          </div>
        ) : !output ? (
          <p className="font-sans text-[var(--text-secondary)]">
            {t("pythonOutput.theProgramFinishedWithoutShowingAnything")}{" "}
            <code className="font-mono text-[var(--text-primary)]">
              print(...)
            </code>{" "}
            {t("pythonOutput.toSeeValuesHere")}
          </p>
        ) : null}

        {result?.truncated && !running ? (
          <p className="font-sans text-[11px] text-[var(--accent-primary)]">
            {t("pythonOutput.theOutputWentOver16Kb")}
          </p>
        ) : null}
      </div>
    </>
  );
}

function PythonAnswer({
  question,
  onAnswer,
}: {
  question: string;
  onAnswer: (text: string) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);

  return (
    <div className="space-y-1.5 font-sans">
      <label
        htmlFor="codit-python-answer"
        className="block text-[11px] text-[var(--text-secondary)]"
      >
        {question.trim() || t("pythonOutput.theProgramIsWaitingForAn")}
      </label>
      <div className="flex items-end gap-2">
        <textarea
          id="codit-python-answer"
          ref={fieldRef}
          rows={Math.min(text.split("\n").length, 6)}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              event.shiftKey ||
              event.nativeEvent.isComposing
            )
              return;
            event.preventDefault();
            onAnswer(text);
          }}
          enterKeyHint="send"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          className="min-h-9 w-full min-w-0 resize-none rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
        />
        <Button size="sm" onClick={() => onAnswer(text)}>
          {t("messageComposer.send")}
        </Button>
      </div>
    </div>
  );
}

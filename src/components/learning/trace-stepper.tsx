"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  changedVariables,
  computeLineHits,
  TRACE_MAX_STEPS,
  type ExecutionTrace,
} from "@/modules/learning/execution-trace";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface TraceStepperProps {
  code: string;
  trace: ExecutionTrace;
  caseLabel: string;
  /** O caso falhou na última execução dos testes. */
  caseFailed?: boolean;
  onClose: () => void;
}

const CONTROL_BUTTON =
  "inline-flex size-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40";

function StepIcon({ kind }: { kind: "first" | "prev" | "next" | "last" | "close" }) {
  const paths: Record<typeof kind, string> = {
    first: "M17 18l-6-6 6-6M7 6v12",
    prev: "M15 18l-6-6 6-6",
    next: "M9 18l6-6-6-6",
    last: "M7 18l6-6-6-6M17 6v12",
    close: "M18 6L6 18M6 6l12 12",
  };
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[kind]} />
    </svg>
  );
}

export function TraceStepper({
  code,
  trace,
  caseLabel,
  caseFailed = false,
  onClose,
}: TraceStepperProps) {
  const { t } = useI18n();
  const lastIndex = Math.max(0, trace.steps.length - 1);
  // Abre no fim: o aluno vê primeiro onde a execução terminou e volta a partir dali.
  const [index, setIndex] = useState(lastIndex);
  const codeRef = useRef<HTMLOListElement | null>(null);

  const lines = useMemo(() => code.split("\n"), [code]);
  const hits = useMemo(() => computeLineHits(trace), [trace]);
  const step = trace.steps[index] ?? null;
  const changed = useMemo(() => changedVariables(trace, index), [trace, index]);
  const outputSoFar = step ? trace.output.slice(0, step.outLength) : trace.output;
  const errorLine = trace.error?.line ?? null;
  const atEnd = index === lastIndex;

  useEffect(() => {
    const container = codeRef.current;
    const lineNumber = step?.line;
    if (!container || !lineNumber) return;
    const row = container.querySelector<HTMLElement>(`[data-line="${lineNumber}"]`);
    if (!row) return;
    const top = row.offsetTop - container.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < container.scrollTop || bottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = Math.max(0, top - container.clientHeight / 3);
    }
  }, [step?.line]);

  function go(next: number) {
    setIndex(Math.min(lastIndex, Math.max(0, next)));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    if (event.key === "ArrowRight") go(index + 1);
    else if (event.key === "ArrowLeft") go(index - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(lastIndex);
    else return;
    event.preventDefault();
  }

  const statusTone = trace.error || trace.timedOut
    ? "border-[var(--status-error)]/35 bg-[var(--status-error)]/10 text-[var(--status-error)]"
    : caseFailed
      ? "border-[var(--status-warning)]/35 bg-[var(--status-warning)]/10 text-[var(--status-warning)]"
      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]";

  const statusText = trace.error
    ? trace.error.message
    : trace.timedOut
      ? t("traceStepper.timeLimitExceeded")
      : trace.limitReached
        ? t("traceStepper.stoppedAtMaxSteps", { max: TRACE_MAX_STEPS })
        : `Retornou ${trace.result ?? "undefined"}`;

  const stackTopFirst = step ? [...step.stack].reverse() : [];
  const variables = step ? Object.entries(step.vars) : [];

  return (
    <section
      aria-labelledby="trace-stepper-title"
      onKeyDown={handleKeyDown}
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
        <div className="min-w-0 space-y-1">
          <h2
            id="trace-stepper-title"
            className="text-sm font-semibold text-[var(--text-primary)]"
          >
            {t("traceStepper.stepByStep")} {caseLabel}
          </h2>
          <p className="truncate font-mono text-xs text-[var(--text-secondary)]">
            {trace.expression || t("traceStepper.fileRun")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`max-w-[18rem] truncate rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${statusTone}`}
            title={statusText}
          >
            {statusText}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("traceStepper.closeStepByStep")}
            className={CONTROL_BUTTON}
          >
            <StepIcon kind="close" />
          </button>
        </div>
      </div>

      {trace.steps.length === 0 ? (
        <p className="px-3.5 py-4 text-sm text-[var(--text-secondary)]">
          {trace.error
            ? t("traceStepper.theCodeStoppedBeforeTheFirst")
            : t("traceStepper.noneOfYourCodeRanFor")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
            <div className="flex items-center gap-1">
              <button type="button" className={CONTROL_BUTTON} onClick={() => go(0)} disabled={index === 0} aria-label={t("traceStepper.first")}>
                <StepIcon kind="first" />
              </button>
              <button type="button" className={CONTROL_BUTTON} onClick={() => go(index - 1)} disabled={index === 0} aria-label={t("traceStepper.previous")}>
                <StepIcon kind="prev" />
              </button>
              <button type="button" className={CONTROL_BUTTON} onClick={() => go(index + 1)} disabled={atEnd} aria-label={t("lesson.explainer.next")}>
                <StepIcon kind="next" />
              </button>
              <button type="button" className={CONTROL_BUTTON} onClick={() => go(lastIndex)} disabled={atEnd} aria-label={t("traceStepper.lastStep")}>
                <StepIcon kind="last" />
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={lastIndex}
              value={index}
              onChange={(event) => go(Number(event.target.value))}
              aria-label={t("traceStepper.runTimeline")}
              aria-valuetext={t("traceStepper.stepStepOfTotalLineLine", { step: index + 1, total: trace.steps.length, line: step?.line ?? "-" })}
              className="min-w-32 flex-1 accent-[var(--accent-primary)]"
            />
            <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
              {t("traceStepper.step")} {index + 1}/{trace.steps.length} · {t("traceStepper.line")} {step?.line ?? "-"}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <ol
              ref={codeRef}
              aria-label={t("traceStepper.codeWithTheCurrentLineHighlighted")}
              className="relative max-h-80 overflow-auto codit-code-surface bg-[var(--bg-code)] py-2 font-mono text-xs leading-6 md:border-r md:border-[var(--border-subtle)]"
            >
              {lines.map((text, lineIndex) => {
                const lineNumber = lineIndex + 1;
                const count = hits.get(lineNumber) ?? 0;
                const isCurrent = step?.line === lineNumber;
                const isErrorLine = atEnd && errorLine === lineNumber;
                return (
                  <li
                    key={lineNumber}
                    data-line={lineNumber}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`grid grid-cols-[2.75rem_2rem_1fr] items-center pr-3 transition-colors ${
                      isErrorLine
                        ? "bg-[var(--status-error)]/15"
                        : isCurrent
                          ? "bg-[var(--accent-soft)]"
                          : ""
                    }`}
                  >
                    <span
                      className={`pr-2 text-right tabular-nums ${
                        count > 0 ? "text-[var(--accent-primary)]" : "text-transparent"
                      }`}
                      title={count > 0 ? `Executada ${count} ${count === 1 ? "vez" : "vezes"}` : undefined}
                    >
                      {count > 0 ? `${count}×` : "0"}
                    </span>
                    <span
                      className={`select-none pr-3 text-right tabular-nums ${
                        isCurrent ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {lineNumber}
                    </span>
                    <span className="whitespace-pre text-[var(--text-primary)]">
                      {text || " "}
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              <div className="space-y-2 p-3.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("traceStepper.variablesAtThisStep")}
                </h3>
                {variables.length === 0 ? (
                  <p className="text-[var(--text-muted)]">{t("traceStepper.noVariablesDefinedYet")}</p>
                ) : (
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono">
                    {variables.map(([name, value]) => {
                      const isChanged = changed.has(name);
                      return (
                        <div key={name} className="contents">
                          <dt className={isChanged ? "font-semibold text-[var(--accent-primary)]" : "text-[var(--text-secondary)]"}>
                            {name}
                          </dt>
                          <dd
                            className={`truncate ${isChanged ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}
                            title={value}
                          >
                            {value}
                            {isChanged && index > 0 ? (
                              <span className="sr-only"> {t("traceStepper.changedInThisStep")}</span>
                            ) : null}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </div>

              <div className="space-y-2 p-3.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("traceStepper.callStack")}
                </h3>
                <ol className="space-y-1 font-mono">
                  {stackTopFirst.map((frame, frameIndex) => (
                    <li
                      key={`${frame}-${frameIndex}`}
                      className={frameIndex === 0 ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]"}
                    >
                      {frame === "global" ? t("traceStepper.mainCode") : `${frame}()`}
                    </li>
                  ))}
                </ol>
              </div>

              <div className="space-y-2 p-3.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  {t("traceStepper.outputSoFar")}
                </h3>
                {outputSoFar ? (
                  <pre className="max-h-28 overflow-auto whitespace-pre-wrap rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] p-2 font-mono text-[var(--text-primary)]">
                    {outputSoFar}
                  </pre>
                ) : (
                  <p className="text-[var(--text-muted)]">{t("traceStepper.nothingPrinted")}</p>
                )}
              </div>
            </div>
          </div>

          <p className="border-t border-[var(--border-subtle)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
            {t("traceStepper.useTheArrowKeysToGo")}
          </p>
        </>
      )}
    </section>
  );
}

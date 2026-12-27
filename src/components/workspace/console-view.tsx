"use client";

import { useLayoutEffect, useRef } from "react";
import {
  clearRunLogs,
  useRunLogs,
  type RunLogEntry,
  type RunLogLevel,
} from "@/modules/workspace/run-session-store";
import { useI18n } from "@/modules/i18n/i18n-provider";

const LEVEL_CLASS: Record<RunLogLevel, string> = {
  log: "text-[var(--status-success)]",
  info: "text-[var(--status-success)]",
  warn: "text-[var(--accent-primary)]",
  error: "text-[var(--status-error)]",
};

interface ConsoleViewProps {
  sessionId: string;
  className?: string;
  bodyClassName?: string;
}

export function ConsoleView({ sessionId, ...props }: ConsoleViewProps) {
  const logs = useRunLogs(sessionId);
  return (
    <ConsoleList
      {...props}
      logs={logs}
      onClear={() => clearRunLogs(sessionId)}
    />
  );
}

interface ConsoleListProps {
  logs: readonly RunLogEntry[];
  onClear: () => void;
  className?: string;
  bodyClassName?: string;
}

export function ConsoleList({
  logs,
  onClear,
  className = "",
  bodyClassName = "",
}: ConsoleListProps) {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement | null>(null);
  const followsEndRef = useRef(true);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && followsEndRef.current) list.scrollTop = list.scrollHeight;
  }, [logs]);

  return (
    <div className={`flex min-h-0 flex-col codit-code-surface ${className}`}>
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 font-mono text-[11px]">
        <span className="text-[var(--text-secondary)]">
          console ({logs.length})
        </span>
        {logs.length > 0 ? (
          <button
            type="button"
            onClick={onClear}
            className="text-[11px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            {t("community.search.clear")}
          </button>
        ) : null}
      </div>
      <div
        ref={listRef}
        role="log"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          followsEndRef.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
        className={`min-h-0 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed ${bodyClassName}`}
      >
        {logs.length === 0 ? (
          <p className="text-[var(--text-muted)]">
            {t("console.noOutputUseConsoleLogTo")}
          </p>
        ) : (
          <ul className="space-y-1">
            {logs.map((entry) => (
              <li key={entry.id} className={LEVEL_CLASS[entry.level]}>
                <span className="mr-1.5 text-[var(--text-secondary)]">
                  [{entry.level}]
                </span>
                <span className="whitespace-pre-wrap break-all">
                  {entry.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

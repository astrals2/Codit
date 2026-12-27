"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { emitProblemToast } from "@/lib/app-toast";
import { createProblemDetails } from "@/lib/problem-details";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  resolveChatRunner,
  runChatSnippet,
  type ChatRunResult,
} from "@/modules/messaging/chat-code-runner";
import {
  createProjectFromSnippet,
  resolveProjectLanguage,
} from "@/modules/messaging/chat-code-project";

export interface CodeMessageBlockProps {
  code: string;
  language?: string | undefined;
  filename?: string | undefined;
  compact?: boolean | undefined;
  /** Mostra "Rodar" para JS/TS/Python/SQL (padrão: sim). */
  allowRun?: boolean | undefined;
  /** Conta de quem lê: permite guardar o trecho como projeto. */
  userId?: string | undefined;
}

type TokenKind = "plain" | "keyword" | "string" | "number" | "comment" | "tag";

interface HighlightToken {
  kind: TokenKind;
  value: string;
}

const KEYWORD_SET = new Set([
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "def",
  "default",
  "elif",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "fn",
  "for",
  "from",
  "func",
  "function",
  "if",
  "import",
  "in",
  "interface",
  "let",
  "match",
  "new",
  "None",
  "null",
  "package",
  "private",
  "public",
  "return",
  "select",
  "SELECT",
  "FROM",
  "WHERE",
  "static",
  "struct",
  "switch",
  "this",
  "throw",
  "true",
  "True",
  "False",
  "try",
  "type",
  "typeof",
  "undefined",
  "var",
  "void",
  "while",
]);

const TOKEN_REGEX =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|<\/?[a-zA-Z][\w-]*[^>]*>|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;

export function tokenizeCodeLine(line: string): HighlightToken[] {
  const tokens: HighlightToken[] = [];
  let lastIndex = 0;

  TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_REGEX.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        kind: "plain",
        value: line.slice(lastIndex, match.index),
      });
    }

    const raw = match[0];
    let kind: TokenKind = "plain";
    if (raw.startsWith("//") || raw.startsWith("/*") || raw.startsWith("#")) {
      kind = "comment";
    } else if (
      raw.startsWith('"') ||
      raw.startsWith("'") ||
      raw.startsWith("`")
    ) {
      kind = "string";
    } else if (raw.startsWith("<") && raw.endsWith(">")) {
      kind = "tag";
    } else if (/^\d/.test(raw)) {
      kind = "number";
    } else if (KEYWORD_SET.has(raw)) {
      kind = "keyword";
    }

    tokens.push({ kind, value: raw });
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: "plain", value: line.slice(lastIndex) });
  }

  return tokens;
}

const TOKEN_CLASS_MAP: Record<TokenKind, string> = {
  plain: "text-[var(--text-primary)]",
  keyword: "font-semibold text-[var(--accent-primary)]",
  string: "text-[var(--status-success)]",
  number: "text-[var(--status-warning)]",
  comment: "italic text-[var(--text-muted)]",
  tag: "text-[var(--status-voice)]",
};


type RunState =
  | { status: "idle" }
  | { status: "running"; stage: "loading" | "running" }
  | { status: "done"; result: ChatRunResult };

type HintState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "done"; text: string; isError: boolean };

const HEADER_BUTTON =
  "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-60";

export function CodeMessageBlock({
  code,
  language = "text",
  filename,
  compact = false,
  allowRun = true,
  userId,
}: CodeMessageBlockProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [openingProject, setOpeningProject] = useState(false);
  const [copied, setCopied] = useState(false);
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [hint, setHint] = useState<HintState>({ status: "idle" });
  const mountedRef = useRef(true);
  const outputId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const lines = useMemo(() => {
    const normalized = code.replace(/\r\n/g, "\n");
    return normalized.split("\n").map((line) => tokenizeCodeLine(line));
  }, [code]);

  const runner = allowRun ? resolveChatRunner(language) : null;
  const projectLanguage = userId ? resolveProjectLanguage(language) : null;
  const lineCountLabel =
    lines.length === 1
      ? t("chatPlus.code.linesOne")
      : t("chatPlus.code.linesMany", { count: lines.length });

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  async function handleRun() {
    if (!runner || run.status === "running") return;
    setHint({ status: "idle" });
    setRun({ status: "running", stage: "loading" });
    // Os executores (sandbox/*) são carregados por import() dentro de runChatSnippet.
    const result = await runChatSnippet(runner, code, {
      onStage: (stage) => {
        if (mountedRef.current) setRun({ status: "running", stage });
      },
    });
    if (mountedRef.current) setRun({ status: "done", result });
  }

  async function handleOpenProject() {
    const client = getSupabaseClient();
    if (!client || !userId || !projectLanguage) return;
    setOpeningProject(true);
    try {
      const projectId = await createProjectFromSnippet(
        userId,
        { title: filename ?? t("chatPlus.code.projectTitle"), language: projectLanguage, code },
        client,
      );
      router.push(`/projetos?projeto=${encodeURIComponent(projectId)}`);
    } catch (error) {
      emitProblemToast(
        createProblemDetails({
          type: "https://codit.app/problems/chat-code-project",
          title: t("chatPlus.code.openProjectFailed"),
          status: 500,
          detail: error instanceof Error && error.message ? error.message : t("studio.tryAgainSoon"),
        }),
      );
      if (mountedRef.current) setOpeningProject(false);
    }
  }

  async function handleHint(error: string) {
    if (hint.status === "loading") return;
    setHint({ status: "loading" });
    const { requestSnippetHint } = await import("@/modules/messaging/chat-code-hint-service");
    const client = getSupabaseClient();
    const response = client
      ? await requestSnippetHint({ language, code, error }, client)
      : ({ ok: false, reason: "not_configured", message: "" } as const);
    if (!mountedRef.current) return;
    if (response.ok) {
      setHint({ status: "done", text: response.reply, isError: false });
      return;
    }
    const key =
      response.reason === "not_configured"
        ? "chatPlus.hint.notConfigured"
        : response.reason === "signed_out"
          ? "chatPlus.hint.signedOut"
          : response.reason === "rate_limited"
            ? "chatPlus.hint.rateLimited"
            : "chatPlus.hint.failed";
    setHint({ status: "done", text: t(key), isError: true });
  }

  const isRunning = run.status === "running";
  const result = run.status === "done" ? run.result : null;

  return (
    <div className="codit-code-surface w-full min-w-[220px] max-w-full overflow-hidden rounded-lg border border-[var(--border-subtle)]">
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-[var(--border-subtle)] py-1 pl-3 pr-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">{language}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">{lineCountLabel}</span>
          {filename ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{filename}</span>
            </>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`${HEADER_BUTTON} text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]`}
          >
            {copied ? t("chatPlus.code.copied") : t("chatPlus.code.copy")}
          </button>
          {projectLanguage ? (
            <button
              type="button"
              onClick={() => void handleOpenProject()}
              disabled={openingProject}
              className={`${HEADER_BUTTON} text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]`}
            >
              {openingProject ? t("chatPlus.code.openingProject") : t("chatPlus.code.openProject")}
            </button>
          ) : null}
          {runner ? (
            <button
              type="button"
              onClick={() => void handleRun()}
              disabled={isRunning}
              aria-label={isRunning ? undefined : t("chatPlus.code.runAria")}
              aria-controls={result ? outputId : undefined}
              className={`${HEADER_BUTTON} bg-[var(--accent-primary)] text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]`}
            >
              {isRunning ? (
                <span
                  aria-hidden="true"
                  className="h-3 w-3 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"
                />
              ) : (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M7 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5Z" />
                </svg>
              )}
              <span>
                {isRunning
                  ? run.stage === "loading"
                    ? t("chatPlus.code.preparing")
                    : t("chatPlus.code.running")
                  : t("chatPlus.code.run")}
              </span>
            </button>
          ) : null}
        </div>
      </div>
      <pre
        className={`overflow-x-auto p-3 font-mono text-xs leading-relaxed ${
          compact ? "max-h-56" : "max-h-80"
        }`}
      >
        <code>
          {lines.map((lineTokens, lineIdx) => (
            <div key={lineIdx} className="flex gap-3">
              <span
                aria-hidden="true"
                className="w-6 shrink-0 select-none text-right text-[11px] text-[var(--text-muted)]"
              >
                {lineIdx + 1}
              </span>
              <span className="min-w-0 whitespace-pre">
                {lineTokens.length === 0
                  ? " "
                  : lineTokens.map((token, tokenIdx) => (
                      <span
                        key={tokenIdx}
                        className={TOKEN_CLASS_MAP[token.kind]}
                      >
                        {token.value}
                      </span>
                    ))}
              </span>
            </div>
          ))}
        </code>
      </pre>
      {result ? (
        <div
          id={outputId}
          role="status"
          aria-live="polite"
          className="border-t border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3 pb-2.5 pt-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {t("chatPlus.code.outputLabel")}
              {result.timedOut ? ` · ${t("chatPlus.code.timedOut")}` : ""}
              {result.truncated ? ` · ${t("chatPlus.code.truncated")}` : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                setRun({ status: "idle" });
                setHint({ status: "idle" });
              }}
              className={`${HEADER_BUTTON} text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]`}
            >
              {t("chatPlus.code.clear")}
            </button>
          </div>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[var(--text-primary)]">
            {result.output ? result.output : null}
            {result.output && result.error ? "\n" : null}
            {result.error ? (
              <span className="text-[color-mix(in_srgb,var(--status-error)_62%,var(--text-primary))]">
                {result.error}
              </span>
            ) : null}
            {!result.output && !result.error ? (
              <span className="text-[var(--text-muted)]">{t("chatPlus.code.noOutput")}</span>
            ) : null}
          </pre>
          {result.error ? (
            <div className="mt-1.5">
              {hint.status === "idle" ? (
                <button
                  type="button"
                  onClick={() => void handleHint(result.error ?? "")}
                  className="inline-flex min-h-8 items-center text-xs font-semibold text-[var(--octopy-accent-text)] underline decoration-current/40 underline-offset-2 hover:decoration-current"
                >
                  {t("chatPlus.hint.ask")}
                </button>
              ) : hint.status === "loading" ? (
                <p className="text-xs text-[var(--text-secondary)]">{t("chatPlus.hint.loading")}</p>
              ) : (
                <div
                  className={`rounded-md border px-2.5 py-2 text-xs leading-relaxed ${
                    hint.isError
                      ? "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      : "border-[color-mix(in_srgb,var(--octopy-accent)_45%,transparent)] text-[var(--text-primary)]"
                  }`}
                >
                  {hint.isError ? null : (
                    <p className="mb-0.5 font-semibold text-[var(--octopy-accent-text)]">
                      {t("chatPlus.hint.title")}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap">{hint.text}</p>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

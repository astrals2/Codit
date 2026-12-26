"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { LanguageBadge } from "@/components/sandbox/language-icon";
import { SandboxFrame } from "@/components/sandbox/sandbox-frame";
import { ConsoleView } from "@/components/workspace/console-view";
import { emitProblemToast } from "@/lib/app-toast";
import { saveFile } from "@/modules/downloads/download-manager";
import { createProblemDetails } from "@/lib/problem-details";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import {
  getLanguageMeta,
  isRemoteRuntimeTarget,
} from "@/modules/sandbox/language-catalog";
import {
  PYODIDE_BOOTSTRAP_ERROR_MESSAGE,
  PYODIDE_EXECUTION_TIMEOUT_MS,
  resetPyodideWorker,
  runPythonCode,
  type PyodideExecResult,
  type PyodideLoadProgress,
} from "@/modules/sandbox/pyodide-runner";
import {
  isRemoteRunnerLanguage,
  REMOTE_RUNNER_MAX_STDIN_BYTES,
  RemoteRunnerError,
  runRemoteCode,
  type RemoteExecResult,
  type RemoteRunnerErrorCode,
} from "@/modules/sandbox/remote-runner";
import { parseSandboxLogs, SANDBOX_MESSAGE_SOURCE } from "@/modules/sandbox/guest";
import {
  buildSandboxedPreviewDocument,
  buildSandboxErrorDocument,
  SANDBOX_EXECUTION_TIMEOUT_MS,
} from "@/modules/sandbox/sandbox-runner";
import {
  resetSqlWorker,
  runSqlCode,
  SQL_BOOTSTRAP_ERROR_MESSAGE,
  SQL_EXECUTION_TIMEOUT_MS,
  SQL_SAMPLE_TABLES,
  type SqlExecResult,
  type SqlLoadProgress,
} from "@/modules/sandbox/sql-runner";
import { buildReactPreview } from "@/modules/sandbox/react-preview";
import { resolveEntryFile } from "@/modules/sandbox/sandbox-files";
import { transpileTypeScript } from "@/modules/sandbox/typescript-runner";
import {
  appendRunLogs,
  appendRunOutput,
  clearRunLogs,
} from "@/modules/workspace/run-session-store";
import { usePythonWarmup } from "@/modules/sandbox/use-python-warmup";

interface SandboxPreviewProps {
  language: SandboxLanguage;
  sourceCode: string;
  projectFiles?: Record<string, string> | null;
  entryFile?: string | null;
  projectTitle?: string;
  runTrigger?: number;
  isVisible?: boolean;
  embedded?: boolean;
  /** Sessão compartilhada com consoles; quem a informa também a descarta. */
  sessionId?: string;
}

function getRuntimeLabel(language: SandboxLanguage): string {
  const meta = getLanguageMeta(language);
  if (language === "typescript") {
    return "TypeScript (Sucrase + Iframe)";
  }
  if (language === "react") {
    return "React JSX (Sucrase + Iframe)";
  }
  if (meta.supportsLivePreview) {
    return "Sandbox Iframe Isolado";
  }
  if (meta.defaultRuntimeTarget === "client_pyodide") {
    return "Pyodide WASM (Worker 5s)";
  }
  if (meta.defaultRuntimeTarget === "client_sql_wasm") {
    return "SQLite WASM (Worker 5s)";
  }
  if (isRemoteRuntimeTarget(meta.defaultRuntimeTarget)) {
    return "Sandbox Remoto Isolado";
  }
  return "Inspeção Estática";
}

function downloadSourceFile(fileName: string, content: string): void {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  void saveFile(fileName, blob).catch((error: unknown) =>
    emitProblemToast(
      createProblemDetails({
        type: "https://codit.app/problems/sandbox-download-error",
        title: "Não foi possível baixar o arquivo",
        status: 500,
        detail: error instanceof Error ? error.message : fileName,
      }),
    ),
  );
}

/** O que está rodando na prévia ao vivo. */
interface PreviewPayload {
  language: SandboxLanguage;
  sourceCode: string;
  files: Record<string, string> | null;
  entryFile: string | null;
}

function isSamePreview(a: PreviewPayload, b: PreviewPayload): boolean {
  if (a.language !== b.language || a.sourceCode !== b.sourceCode || a.entryFile !== b.entryFile) {
    return false;
  }
  const names = Object.keys(a.files ?? {});
  return (
    names.length === Object.keys(b.files ?? {}).length &&
    names.every((name) => a.files?.[name] === b.files?.[name])
  );
}

async function buildAsyncPreview(payload: PreviewPayload, runId: string): Promise<string> {
  if (payload.language === "react") {
    const entry = resolveEntryFile("react", payload.files ?? {}, payload.entryFile);
    return buildReactPreview({ ...payload.files, [entry]: payload.sourceCode }, entry, runId);
  }
  const output = await transpileTypeScript(payload.sourceCode);
  if (output.ok) return buildSandboxedPreviewDocument(payload.language, output.code, runId);
  const place =
    output.line === undefined
      ? ""
      : ` (linha ${output.line}${output.column === undefined ? "" : `, coluna ${output.column}`})`;
  return buildSandboxErrorDocument("Erro ao transpilar TypeScript", `${output.error}${place}`, runId);
}

export function SandboxPreview({
  language,
  sourceCode,
  projectFiles = null,
  entryFile = null,
  projectTitle = "",
  runTrigger = 0,
  isVisible = true,
  embedded = false,
  sessionId: sharedSessionId,
}: SandboxPreviewProps) {
  const meta = getLanguageMeta(language);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const ownSessionId = useId();
  const sessionId = sharedSessionId ?? ownSessionId;
  // Em React, qualquer arquivo do projeto muda a prévia, não só o principal.
  const previewFiles = language === "react" ? projectFiles : null;
  const previewEntry = language === "react" ? entryFile : null;
  const preview = useMemo<PreviewPayload>(
    () => ({ language, sourceCode, files: previewFiles, entryFile: previewEntry }),
    [language, previewEntry, previewFiles, sourceCode],
  );
  const lastExecutedRef = useRef(preview);
  const lastRunTriggerRef = useRef(runTrigger);

  const [executedPayload, setExecutedPayload] = useState(preview);
  const [runCounter, setRunCounter] = useState(1);
  const [transpiledDoc, setTranspiledDoc] = useState<{
    runId: string;
    html: string;
  } | null>(null);
  const [readyRunId, setReadyRunId] = useState<string | null>(null);
  const [timedOutRun, setTimedOutRun] = useState<{
    runId: string;
    reason: "execution" | "handshake";
  } | null>(null);
  const deliveredRunIdRef = useRef<string | null>(null);
  /** Cresce só quando a pessoa manda executar; a prévia automática não conta. */
  const [requestedRuns, setRequestedRuns] = useState(0);
  const [copied, setCopied] = useState(false);

  const isPythonPyodide = meta.defaultRuntimeTarget === "client_pyodide";
  usePythonWarmup(isPythonPyodide);
  const isSqlWasm = meta.defaultRuntimeTarget === "client_sql_wasm";
  const isRemoteCompiled =
    isRemoteRuntimeTarget(meta.defaultRuntimeTarget) &&
    isRemoteRunnerLanguage(language);

  const scopeKey = `${projectTitle}::${language}`;

  useEffect(() => () => clearRunLogs(ownSessionId), [ownSessionId]);

  // Estado Python (Pyodide)
  const [pythonRunning, setPythonRunning] = useState(false);
  const [pythonProgressState, setPythonProgressState] = useState<{
    scope: string;
    value: PyodideLoadProgress;
  } | null>(null);
  const [pythonResultState, setPythonResultState] = useState<{
    scope: string;
    value: PyodideExecResult;
  } | null>(null);
  const pythonProgress =
    pythonProgressState?.scope === scopeKey ? pythonProgressState.value : null;
  const pythonResult =
    pythonResultState?.scope === scopeKey ? pythonResultState.value : null;

  // Estado SQL (sql.js WASM)
  const [sqlRunning, setSqlRunning] = useState(false);
  const [sqlProgressState, setSqlProgressState] = useState<{
    scope: string;
    value: SqlLoadProgress;
  } | null>(null);
  const [sqlResultState, setSqlResultState] = useState<{
    scope: string;
    value: SqlExecResult;
  } | null>(null);
  const [showSqlSchema, setShowSqlSchema] = useState(false);
  const sqlProgress =
    sqlProgressState?.scope === scopeKey ? sqlProgressState.value : null;
  const sqlResult =
    sqlResultState?.scope === scopeKey ? sqlResultState.value : null;

  // Estado Remoto (Judge0 / Piston via Edge Function code-runner)
  const [remoteStdin, setRemoteStdin] = useState("");
  const [remoteRunning, setRemoteRunning] = useState(false);
  const [remoteResultState, setRemoteResultState] = useState<{
    scope: string;
    value: RemoteExecResult;
  } | null>(null);
  const [remoteErrorState, setRemoteErrorState] = useState<{
    scope: string;
    message: string;
    code: RemoteRunnerErrorCode;
  } | null>(null);
  const remoteResult =
    remoteResultState?.scope === scopeKey ? remoteResultState.value : null;
  const remoteError =
    remoteErrorState?.scope === scopeKey ? remoteErrorState : null;

  useEffect(() => {
    return () => {
      resetPyodideWorker();
      resetSqlWorker();
    };
  }, [projectTitle, language]);

  const handleRunPython = useCallback(async () => {
    if (pythonRunning) return;
    setPythonRunning(true);
    setPythonResultState(null);
    try {
      const result = await runPythonCode(sourceCode, {
        timeoutMs: PYODIDE_EXECUTION_TIMEOUT_MS,
        files: projectFiles ?? undefined,
        entryFile: entryFile ?? undefined,
        onProgress: (progress) =>
          setPythonProgressState({ scope: scopeKey, value: progress }),
      });
      setPythonResultState({ scope: scopeKey, value: result });
      clearRunLogs(sessionId);
      appendRunOutput(sessionId, {
        stdout: result.stdout,
        stderr: result.stderr,
        error: result.runtimeError,
      });
    } finally {
      setPythonRunning(false);
    }
  }, [entryFile, projectFiles, pythonRunning, scopeKey, sessionId, sourceCode]);

  const handleRunSql = useCallback(async () => {
    if (sqlRunning) return;
    setSqlRunning(true);
    setSqlResultState(null);
    try {
      const result = await runSqlCode(sourceCode, {
        timeoutMs: SQL_EXECUTION_TIMEOUT_MS,
        onProgress: (progress) =>
          setSqlProgressState({ scope: scopeKey, value: progress }),
      });
      setSqlResultState({ scope: scopeKey, value: result });
      clearRunLogs(sessionId);
      appendRunOutput(sessionId, {
        info: result.runtimeError
          ? null
          : `SQL concluído em ${result.executionMs} ms · ${result.tables.length} tabela(s) · ${result.rowsModified} linha(s) alterada(s)`,
        error: result.runtimeError,
      });
    } finally {
      setSqlRunning(false);
    }
  }, [scopeKey, sessionId, sourceCode, sqlRunning]);

  const handleRunRemote = useCallback(async () => {
    if (remoteRunning || !isRemoteRunnerLanguage(language)) return;
    setRemoteRunning(true);
    setRemoteErrorState(null);
    setRemoteResultState(null);
    try {
      const result = await runRemoteCode({
        language,
        code: sourceCode,
        stdin: remoteStdin,
      });
      setRemoteResultState({ scope: scopeKey, value: result });
      clearRunLogs(sessionId);
      appendRunOutput(sessionId, {
        info: result.statusLabel,
        stdout: result.stdout,
        stderr: result.stderr,
      });
    } catch (err) {
      const message =
        err instanceof RemoteRunnerError
          ? err.message
          : "Não foi possível executar o código remotamente agora.";
      const status = err instanceof RemoteRunnerError ? err.status : 503;
      const code: RemoteRunnerErrorCode =
        err instanceof RemoteRunnerError ? err.code : "service_unavailable";
      setRemoteErrorState({ scope: scopeKey, message, code });
      clearRunLogs(sessionId);
      appendRunOutput(sessionId, { error: message });
      emitProblemToast(
        createProblemDetails({
          type:
            code === "rate_limited"
              ? "https://codit.dev/problems/code-runner-rate-limit"
              : code === "service_not_configured"
                ? "https://codit.dev/problems/code-runner-not-configured"
                : "https://codit.dev/problems/code-runner-error",
          status,
          title:
            code === "rate_limited"
              ? "Limite de execuções atingido"
              : code === "service_not_configured"
                ? "Execução remota não configurada"
                : "Falha na execução remota",
          detail: message,
        }),
      );
    } finally {
      setRemoteRunning(false);
    }
  }, [language, remoteRunning, remoteStdin, scopeKey, sessionId, sourceCode]);

  const startPreview = useCallback(
    (requested: boolean) => {
      lastExecutedRef.current = preview;
      deliveredRunIdRef.current = null;
      clearRunLogs(sessionId);
      setReadyRunId(null);
      setTimedOutRun(null);
      setExecutedPayload(preview);
      setRunCounter((current) => current + 1);
      if (requested) setRequestedRuns((current) => current + 1);
    },
    [preview, sessionId, setReadyRunId, setTimedOutRun, setExecutedPayload, setRunCounter, setRequestedRuns],
  );

  // Execução imediata quando acionada por atalho (Ctrl+Enter) ou botão externo
  useEffect(() => {
    if (runTrigger === lastRunTriggerRef.current) {
      return;
    }
    lastRunTriggerRef.current = runTrigger;

    const timer = window.setTimeout(() => {
      if (meta.supportsLivePreview) {
        startPreview(true);
        return;
      }

      if (isPythonPyodide) {
        void handleRunPython();
        return;
      }

      if (isSqlWasm) {
        void handleRunSql();
        return;
      }

      if (isRemoteCompiled) {
        void handleRunRemote();
      }
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    handleRunPython,
    handleRunRemote,
    handleRunSql,
    isPythonPyodide,
    isRemoteCompiled,
    isSqlWasm,
    language,
    meta.supportsLivePreview,
    runTrigger,
    startPreview,
  ]);

  // Debounce automático quando usuário edita código ou troca linguagem no estúdio (apenas live preview)
  useEffect(() => {
    if (!meta.supportsLivePreview) {
      return;
    }

    if (isSamePreview(lastExecutedRef.current, preview)) {
      return;
    }

    const delayMs = lastExecutedRef.current.language !== language ? 0 : 450;
    const timer = window.setTimeout(() => {
      // Quem clicou em "Executar" antes do prazo já está vendo esta versão.
      if (!isSamePreview(lastExecutedRef.current, preview)) startPreview(false);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [language, meta.supportsLivePreview, preview, startPreview]);

  const activeRunId = `codit-run-${runCounter}`;
  const isTimedOut = timedOutRun?.runId === activeRunId;
  const timeoutReason = isTimedOut ? timedOutRun.reason : null;
  const isReady = readyRunId === activeRunId;
  const needsAsyncTranspile =
    meta.supportsLivePreview &&
    (executedPayload.language === "typescript" ||
      executedPayload.language === "react");

  const syncSrcDoc = useMemo(() => {
    if (!meta.supportsLivePreview || needsAsyncTranspile) {
      return "";
    }
    return buildSandboxedPreviewDocument(
      executedPayload.language,
      executedPayload.sourceCode,
      activeRunId,
    );
  }, [
    activeRunId,
    executedPayload.language,
    executedPayload.sourceCode,
    meta.supportsLivePreview,
    needsAsyncTranspile,
  ]);

  // Monta o documento sob demanda apenas para TS e React
  useEffect(() => {
    if (!needsAsyncTranspile) {
      return;
    }

    let cancelled = false;
    void buildAsyncPreview(executedPayload, activeRunId).then((html) => {
      if (!cancelled) setTranspiledDoc({ runId: activeRunId, html });
    });

    return () => {
      cancelled = true;
    };
  }, [activeRunId, executedPayload, needsAsyncTranspile]);

  const srcDoc = needsAsyncTranspile
    ? transpiledDoc?.runId === activeRunId
      ? transpiledDoc.html
      : ""
    : syncSrcDoc;
  // Enquanto o React ainda está sendo baixado, a demora não é do código do aluno.
  const hasDocument = srcDoc !== "";

  useEffect(() => {
    if (!meta.supportsLivePreview) {
      return;
    }

    let gotReady = false;
    const timeoutId = isVisible && hasDocument
      ? window.setTimeout(() => {
          if (!gotReady) {
            const reason =
              deliveredRunIdRef.current === activeRunId
                ? "execution"
                : "handshake";
            setTimedOutRun({ runId: activeRunId, reason });
          }
        }, SANDBOX_EXECUTION_TIMEOUT_MS)
      : null;

    function handleMessage(event: MessageEvent) {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) {
        return;
      }

      const data = event.data as
        | {
            source?: string;
            runId?: string;
            type?: string;
            entries?: unknown;
          }
        | undefined;

      if (!data || data.source !== SANDBOX_MESSAGE_SOURCE || data.runId !== activeRunId) {
        return;
      }

      if (data.type === "ready") {
        gotReady = true;
        if (timeoutId !== null) {
          window.clearTimeout(timeoutId);
        }
        setReadyRunId(activeRunId);
        return;
      }

      if (data.type === "clear") {
        clearRunLogs(sessionId);
        return;
      }

      if (data.type === "logs") {
        appendRunLogs(sessionId, parseSandboxLogs(data.entries));
      }
    }

    window.addEventListener("message", handleMessage);
    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      window.removeEventListener("message", handleMessage);
    };
  }, [activeRunId, hasDocument, isVisible, meta.supportsLivePreview, sessionId]);

  function handleRerun() {
    startPreview(true);
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(sourceCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const containerClass = embedded
    ? "flex h-full min-w-0 flex-col overflow-hidden"
    : "flex h-full min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)]";

  // 1. Python (Pyodide WASM Worker)
  if (!meta.supportsLivePreview && isPythonPyodide) {
    return (
      <div className={`${containerClass} codit-code-surface bg-[var(--bg-code)] text-[var(--text-primary)]`}>
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <LanguageBadge language={language} size="xs" showFileName />
            <span className="hidden truncate font-mono text-[11px] text-[var(--text-secondary)] sm:inline">
              {getRuntimeLabel(language)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
            <button
              type="button"
              onClick={() => void handleRunPython()}
              disabled={pythonRunning}
              className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              {pythonRunning ? "Executando..." : "Executar Python"}
            </button>
          </div>
        </div>

        {pythonProgress && pythonProgress.stage !== "ready" ? (
          <div
            role="status"
            className="space-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2 text-[var(--text-primary)]">
              <span>{pythonProgress.label}</span>
              <span className="font-mono text-[11px] text-[var(--accent-primary)]">
                {pythonProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{ width: `${pythonProgress.percent}%` }}
              />
            </div>
          </div>
        ) : null}

        <div className="flex-1 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
          {!pythonResult ? (
            <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]">
              <p className="font-mono text-xs font-medium text-[var(--text-primary)]">
                Python isolado sob demanda (Web Worker + Pyodide WASM)
              </p>
              <p className="max-w-sm font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                Clique em &ldquo;Executar Python&rdquo; para carregar o runtime
                no Worker dedicado e capturar stdout/stderr (máx. 16 KB, timeout
                5s).
              </p>
            </div>
          ) : pythonResult.bootstrapError ? (
            <div
              role="alert"
              className="space-y-2 rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--text-primary)]"
            >
              <p className="font-sans text-xs font-semibold text-[var(--status-error)]">
                {PYODIDE_BOOTSTRAP_ERROR_MESSAGE}
              </p>
              {pythonResult.runtimeError &&
              pythonResult.runtimeError !== PYODIDE_BOOTSTRAP_ERROR_MESSAGE ? (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {pythonResult.runtimeError}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => void handleRunPython()}
                disabled={pythonRunning}
                className="rounded-md bg-[var(--accent-primary)] px-3 py-1 font-sans text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                Tentar de novo
              </button>
            </div>
          ) : pythonResult.timedOut ? (
            <div
              role="alert"
              className="space-y-1.5 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3 text-[var(--text-primary)]"
            >
              <p className="font-semibold text-[var(--accent-primary)]">
                Execução encerrada pelo watchdog de segurança (5s · RN-202)
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {pythonResult.runtimeError}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pythonResult.stdout ? (
                <div>
                  <p className="mb-1 font-mono text-[11px] text-[var(--status-success)]">
                    stdout
                  </p>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)]">
                    {pythonResult.stdout}
                  </pre>
                </div>
              ) : null}

              {pythonResult.stderr ? (
                <div>
                  <p className="mb-1 font-mono text-[11px] text-[var(--status-error)]">
                    stderr
                  </p>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--status-error)]">
                    {pythonResult.stderr}
                  </pre>
                </div>
              ) : null}

              {!pythonResult.stdout && !pythonResult.stderr ? (
                <p className="text-[var(--text-secondary)]">
                  Execução concluída sem saída no console. Use{" "}
                  <code className="font-mono text-[var(--text-primary)]">print(...)</code>{" "}
                  para imprimir valores.
                </p>
              ) : null}

              {pythonResult.truncated ? (
                <p className="text-[11px] text-[var(--accent-primary)]">
                  Saída truncada no limite de 16 KB.
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>
            {pythonResult
              ? `Última execução: ${pythonResult.executionMs}ms`
              : "Runtime sob demanda · Watchdog 5s"}
          </span>
          <button
            type="button"
            onClick={() => downloadSourceFile(meta.fileName, sourceCode)}
            className="font-mono text-[11px] text-[var(--text-secondary)] underline-offset-2 transition-colors hover:text-[var(--text-primary)] hover:underline"
          >
            Baixar {meta.fileName}
          </button>
        </div>
      </div>
    );
  }

  // 2. SQL (SQLite WASM em Web Worker isolado)
  if (!meta.supportsLivePreview && isSqlWasm) {
    return (
      <div className={`${containerClass} codit-code-surface bg-[var(--bg-code)] text-[var(--text-primary)]`}>
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <LanguageBadge language={language} size="xs" showFileName />
            <span className="hidden truncate font-mono text-[11px] text-[var(--text-secondary)] sm:inline">
              {getRuntimeLabel(language)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowSqlSchema((v) => !v)}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {showSqlSchema ? "Ocultar tabelas" : "Tabelas"}
            </button>
            <button
              type="button"
              onClick={() => void handleRunSql()}
              disabled={sqlRunning}
              className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              {sqlRunning ? "Executando..." : "Executar SQL"}
            </button>
          </div>
        </div>

        {showSqlSchema ? (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
            <p className="mb-1 font-sans text-xs font-medium text-[var(--text-primary)]">
              Tabelas de exemplo carregadas em memória (SQLite):
            </p>
            <ul className="space-y-0.5">
              {SQL_SAMPLE_TABLES.map((schema) => (
                <li key={schema} className="break-all">
                  {schema}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {sqlProgress && sqlProgress.stage !== "ready" ? (
          <div
            role="status"
            className="space-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between gap-2 text-[var(--text-primary)]">
              <span>{sqlProgress.label}</span>
              <span className="font-mono text-[11px] text-[var(--accent-primary)]">
                {sqlProgress.percent}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{ width: `${sqlProgress.percent}%` }}
              />
            </div>
          </div>
        ) : null}

        <div className="flex-1 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
          {!sqlResult ? (
            <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]">
              <p className="font-mono text-xs font-medium text-[var(--text-primary)]">
                SQLite isolado no navegador (Worker + WASM)
              </p>
              <p className="max-w-sm font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                Clique em &ldquo;Executar SQL&rdquo; para rodar consultas em um
                banco de exemplo em memória (tabelas{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  sandbox_projects
                </code>
                ,{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  profiles
                </code>
                ,{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  tracks
                </code>{" "}
                e{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  lessons
                </code>
                ).
              </p>
            </div>
          ) : sqlResult.bootstrapError ? (
            <div
              role="alert"
              className="space-y-2 rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--text-primary)]"
            >
              <p className="font-sans text-xs font-semibold text-[var(--status-error)]">
                {SQL_BOOTSTRAP_ERROR_MESSAGE}
              </p>
              {sqlResult.runtimeError &&
              sqlResult.runtimeError !== SQL_BOOTSTRAP_ERROR_MESSAGE ? (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {sqlResult.runtimeError}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => void handleRunSql()}
                disabled={sqlRunning}
                className="rounded-md bg-[var(--accent-primary)] px-3 py-1 font-sans text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
              >
                Tentar de novo
              </button>
            </div>
          ) : sqlResult.timedOut ? (
            <div
              role="alert"
              className="space-y-1.5 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3 text-[var(--text-primary)]"
            >
              <p className="font-semibold text-[var(--accent-primary)]">
                Consulta encerrada pelo watchdog de segurança (5s)
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {sqlResult.runtimeError}
              </p>
            </div>
          ) : sqlResult.runtimeError ? (
            <div
              role="alert"
              className="rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--status-error)]"
            >
              <p className="mb-1 font-sans text-xs font-semibold">
                Erro na consulta SQL
              </p>
              <pre className="whitespace-pre-wrap break-words text-[11px]">
                {sqlResult.runtimeError}
              </pre>
            </div>
          ) : sqlResult.tables.length === 0 ? (
            <p className="text-[var(--text-secondary)]">
              Consulta executada com sucesso ({sqlResult.rowsModified}{" "}
              {sqlResult.rowsModified === 1
                ? "registro afetado"
                : "registros afetados"}
              ). Use <code className="font-mono text-[var(--text-primary)]">SELECT</code>{" "}
              para visualizar linhas.
            </p>
          ) : (
            <div className="space-y-4">
              {sqlResult.tables.map((table, tIdx) => (
                <div
                  key={`sql-table-${tIdx}`}
                  className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                >
                  <table className="w-full border-collapse text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                        {table.columns.map((col, cIdx) => (
                          <th
                            key={`col-${cIdx}`}
                            className="px-2.5 py-1.5 font-semibold text-[var(--text-primary)]"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, table.columns.length)}
                            className="px-2.5 py-2 text-[var(--text-muted)]"
                          >
                            Nenhuma linha retornada.
                          </td>
                        </tr>
                      ) : (
                        table.rows.map((row, rIdx) => (
                          <tr
                            key={`row-${rIdx}`}
                            className="border-b border-[var(--border-subtle)]/60 last:border-b-0"
                          >
                            {row.map((cell, cellIdx) => (
                              <td
                                key={`cell-${rIdx}-${cellIdx}`}
                                className="px-2.5 py-1.5 text-[var(--text-primary)]"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ))}

              {sqlResult.truncated ? (
                <p className="text-[11px] text-[var(--accent-primary)]">
                  Resultado truncado no limite de segurança (16 KB / 200 linhas).
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>
            {sqlResult
              ? `Última execução: ${sqlResult.executionMs}ms`
              : "SQLite em memória · Watchdog 5s"}
          </span>
          <button
            type="button"
            onClick={() => downloadSourceFile(meta.fileName, sourceCode)}
            className="font-mono text-[11px] text-[var(--text-secondary)] underline-offset-2 transition-colors hover:text-[var(--text-primary)] hover:underline"
          >
            Baixar {meta.fileName}
          </button>
        </div>
      </div>
    );
  }

  // 3. Execução Remota (Judge0 CE / Piston via Edge Function autenticada code-runner)
  if (!meta.supportsLivePreview && isRemoteCompiled) {
    return (
      <div className={`${containerClass} codit-code-surface bg-[var(--bg-code)] text-[var(--text-primary)]`}>
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <LanguageBadge language={language} size="xs" showFileName />
            <span className="hidden truncate font-mono text-[11px] text-[var(--text-secondary)] sm:inline">
              {getRuntimeLabel(language)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
            <button
              type="button"
              onClick={() => void handleRunRemote()}
              disabled={remoteRunning}
              className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              {remoteRunning ? "Executando..." : `Executar ${meta.shortLabel}`}
            </button>
          </div>
        </div>

        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
          <label
            htmlFor="codit-remote-stdin"
            className="mb-1 block font-sans text-[11px] font-medium text-[var(--text-secondary)]"
          >
            Entrada padrão (stdin, opcional · máx.{" "}
            {Math.round(REMOTE_RUNNER_MAX_STDIN_BYTES / 1024)} KB)
          </label>
          <textarea
            id="codit-remote-stdin"
            rows={2}
            value={remoteStdin}
            onChange={(ev) => setRemoteStdin(ev.target.value)}
            placeholder="Digite entradas lidas pelo programa (uma por linha)..."
            className="w-full resize-y rounded-md border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </div>

        <div className="flex-1 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
          {remoteRunning ? (
            <div
              role="status"
              className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent-primary)]" />
              <p className="font-sans text-xs text-[var(--text-primary)]">
                Compilando e executando {meta.label} em ambiente isolado...
              </p>
            </div>
          ) : remoteError ? (
            remoteError.code === "service_not_configured" ? (
              <div
                role="status"
                className="space-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 text-[var(--text-primary)]"
              >
                <p className="font-sans text-xs font-semibold text-[var(--accent-primary)]">
                  Serviço não configurado: execução remota indisponível neste ambiente
                </p>
                <p className="font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                  {remoteError.message} Você pode continuar editando, salvando,
                  copiando ou baixando o arquivo{" "}
                  <code className="font-mono text-[var(--text-primary)]">
                    {meta.fileName}
                  </code>
                  .
                </p>
              </div>
            ) : (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--status-error)]"
              >
                <p className="font-sans text-xs font-semibold">
                  Erro: não foi possível concluir a execução
                </p>
                <p className="font-sans text-xs text-[var(--text-primary)]">
                  {remoteError.message}
                </p>
                <button
                  type="button"
                  onClick={() => void handleRunRemote()}
                  className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  Tentar novamente
                </button>
              </div>
            )
          ) : !remoteResult ? (
            <div className="flex h-full min-h-[160px] flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]">
              <p className="font-mono text-xs font-medium text-[var(--text-primary)]">
                Execução remota isolada ({meta.label})
              </p>
              <p className="max-w-sm font-sans text-xs leading-relaxed text-[var(--text-secondary)]">
                Clique em &ldquo;Executar {meta.shortLabel}&rdquo; ou pressione{" "}
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px]">
                  Ctrl+Enter
                </kbd>{" "}
                para compilar e rodar o código com limites de CPU (5s), memória
                (128 MB) e saída (16 KB).
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    remoteResult.timedOut || remoteResult.exitCode !== 0
                      ? "bg-[var(--status-error)]/15 text-[var(--status-error)]"
                      : "bg-[var(--status-success)]/15 text-[var(--status-success)]"
                  }`}
                >
                  {remoteResult.statusLabel}
                </span>
                {remoteResult.exitCode !== null ? (
                  <span className="text-[var(--text-secondary)]">
                    código de saída: {remoteResult.exitCode}
                  </span>
                ) : null}
                <span className="text-[var(--text-secondary)]">
                  tempo: {remoteResult.executionMs}ms
                </span>
              </div>

              {remoteResult.stdout ? (
                <div>
                  <p className="mb-1 font-mono text-[11px] text-[var(--status-success)]">
                    stdout
                  </p>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)]">
                    {remoteResult.stdout}
                  </pre>
                </div>
              ) : null}

              {remoteResult.stderr ? (
                <div>
                  <p className="mb-1 font-mono text-[11px] text-[var(--status-error)]">
                    stderr
                  </p>
                  <pre className="whitespace-pre-wrap break-words rounded-md border border-[var(--status-error)]/35 bg-[var(--status-error)]/10 p-3 text-[var(--status-error)]">
                    {remoteResult.stderr}
                  </pre>
                </div>
              ) : null}

              {!remoteResult.stdout && !remoteResult.stderr ? (
                <p className="text-[var(--text-secondary)]">
                  Execução concluída sem saída padrão.
                </p>
              ) : null}

              {remoteResult.truncated ? (
                <p className="text-[11px] text-[var(--accent-primary)]">
                  Saída truncada no limite de 16 KB.
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>
            {remoteResult
              ? `Última execução: ${remoteResult.executionMs}ms`
              : "Limite: 10 execuções/min · CPU 5s"}
          </span>
          <button
            type="button"
            onClick={() => downloadSourceFile(meta.fileName, sourceCode)}
            className="font-mono text-[11px] text-[var(--text-secondary)] underline-offset-2 transition-colors hover:text-[var(--text-primary)] hover:underline"
          >
            Baixar {meta.fileName}
          </button>
        </div>
      </div>
    );
  }

  // 4. Fallback estático (caso alguma linguagem não tenha runner configurado)
  if (!meta.supportsLivePreview) {
    const lineCount = sourceCode ? sourceCode.split(/\r?\n/).length : 0;
    const lines = sourceCode.split(/\r?\n/);

    return (
      <div className={`${containerClass} codit-code-surface bg-[var(--bg-code)] text-[var(--text-primary)]`}>
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <LanguageBadge language={language} size="xs" showFileName />
            <span className="hidden truncate font-mono text-[11px] text-[var(--text-secondary)] sm:inline">
              {getRuntimeLabel(language)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
            <button
              type="button"
              onClick={() => downloadSourceFile(meta.fileName, sourceCode)}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              Baixar
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3.5 font-mono text-xs leading-relaxed">
          {sourceCode.trim() ? (
            <div className="space-y-0.5">
              {lines.map((line, index) => (
                <div key={`${index}-${line.length}`} className="flex gap-3">
                  <span className="w-7 shrink-0 select-none text-right text-[var(--text-muted)]">
                    {index + 1}
                  </span>
                  <span className="whitespace-pre-wrap break-all text-[var(--text-primary)]">
                    {line || " "}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-10 text-center font-sans text-xs text-[var(--text-secondary)]">
              Escreva seu código em {meta.label} no editor ao lado.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
          <span>
            {lineCount} {lineCount === 1 ? "linha" : "linhas"} ·{" "}
            {sourceCode.length.toLocaleString("pt-BR")} chars
          </span>
          <span className="truncate text-[var(--text-muted)]">
            Salvo com segurança na sua conta
          </span>
        </div>
      </div>
    );
  }

  // 5. Live Preview Iframe (HTML/CSS/JS, TypeScript, React JSX)
  return (
    <div className={`${containerClass} bg-[var(--bg-surface)]`}>
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              isTimedOut
                ? "bg-[var(--status-error)]"
                : isReady
                  ? "bg-[var(--status-success)]"
                  : "animate-pulse bg-[var(--accent-primary)]"
            }`}
          />
          <span className="truncate font-mono text-xs tracking-tight text-[var(--text-primary)]">
            {isTimedOut
              ? timeoutReason === "handshake"
                ? "sandbox não respondeu"
                : "watchdog 4s (tempo limite)"
              : isReady
                ? getRuntimeLabel(language)
                : "executando..."}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            {copied ? "Copiado" : "Copiar"}
          </button>
          <button
            type="button"
            onClick={handleRerun}
            className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            Executar
          </button>
        </div>
      </div>

      <div
        className={`relative flex-1 bg-white ${embedded ? "min-h-[72px]" : "min-h-[220px]"}`}
      >
        {isTimedOut ? (
          <div
            role="alert"
            className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 codit-code-surface bg-[var(--bg-code)] p-5 text-center text-[var(--text-primary)]"
          >
            {timeoutReason === "handshake" ? (
              <>
                <p className="font-mono text-xs font-semibold text-[var(--status-error)]">
                  O ambiente de preview não respondeu ao handshake
                </p>
                <p className="max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
                  O iframe carregou, mas não confirmou a inicialização. Verifique
                  se algum bloqueio de segurança ou extensão está interferindo e
                  tente novamente.
                </p>
                <button
                  type="button"
                  onClick={handleRerun}
                  className="rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                >
                  Tentar de novo
                </button>
              </>
            ) : (
              <>
                <p className="font-mono text-xs font-semibold text-[var(--accent-primary)]">
                  Execução encerrada pelo watchdog de segurança (4s)
                </p>
                <p className="max-w-sm text-xs leading-relaxed text-[var(--text-secondary)]">
                  Verifique se há algum loop infinito no seu código e clique em
                  &ldquo;Reiniciar sandbox&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={handleRerun}
                  className="rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                >
                  Reiniciar sandbox
                </button>
              </>
            )}
          </div>
        ) : (
          <SandboxFrame
            ref={iframeRef}
            title={`Pré-visualização isolada: ${projectTitle || meta.label}`}
            html={srcDoc}
            dialogSession={requestedRuns}
            onRestart={() => clearRunLogs(sessionId)}
            onDelivered={() => {
              deliveredRunIdRef.current = activeRunId;
            }}
            className={`h-full w-full border-0 ${embedded ? "min-h-0" : "min-h-[220px]"}`}
          />
        )}
      </div>

      <ConsoleView
        sessionId={sessionId}
        className="shrink-0 border-t border-[var(--border-subtle)]"
        bodyClassName="max-h-28"
      />
    </div>
  );
}

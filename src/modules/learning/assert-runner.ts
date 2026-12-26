import { CONSOLE_FORMAT_SOURCE, WORKER_DIALOGS_SOURCE } from "@/modules/sandbox/console-format";
import { ERROR_LOCATION_SOURCE, LINE_PROBE_SCRIPT } from "@/modules/sandbox/error-location";
import { guardLoops, LOOP_TICK_NAME, LOOP_TICK_SOURCE } from "@/modules/sandbox/loop-guard";
import { loadSandboxDocument, resolveSandboxHosts } from "@/modules/sandbox/sandbox-origin";
import {
  prepareInlineScripts,
  SANDBOX_EXECUTION_TIMEOUT_MS,
} from "@/modules/sandbox/sandbox-runner";
import type { LessonTestCase } from "@/modules/learning/learning-schemas";

export const LESSON_RUNNER_SOURCE = "codit-lesson-runner";
export const LESSON_ASSERT_TIMEOUT_MS = SANDBOX_EXECUTION_TIMEOUT_MS;
/** Um pouco antes do limite total, para dizer qual laço não termina em vez de só "tempo excedido". */
const LESSON_LOOP_LIMIT_MS = LESSON_ASSERT_TIMEOUT_MS - 1000;
const LESSON_FRAME_LOAD_TIMEOUT_MS = 15_000;
const MAX_LESSON_CONSOLE_LINES = 200;
const USER_CODE_MARKER =
  "(function(console, __coditDeepEqual, __coditFormatValue, __coditErrorText) {\n";

/** Console da lição. Na de HTML, os scripts do aluno e os testes escrevem na mesma lista. */
const LESSON_CONSOLE_SOURCE = `${CONSOLE_FORMAT_SOURCE}${WORKER_DIALOGS_SOURCE}
  var consoleLines = globalThis.__coditConsoleLines || [];
  var MAX_LOGS = ${MAX_LESSON_CONSOLE_LINES};
  function write(level, text) {
    if (consoleLines.length > MAX_LOGS) return;
    var mark = level === "warn" ? "[aviso] " : level === "error" ? "[erro] " : "";
    consoleLines.push(consoleLines.length === MAX_LOGS
      ? "[aviso] Saída cortada em " + MAX_LOGS + " linhas."
      : mark + text);
  }
  // Método que só existe no navegador (trace, profile...) não pode reprovar a solução.
  var safeConsole = {};
  Object.keys(console).forEach(function(name) { safeConsole[name] = function() {}; });
  Object.assign(safeConsole, __coditConsole(write, function() { consoleLines.length = 0; }));
  Object.assign(globalThis, __coditDialogs(safeConsole));
`;

export interface AssertCaseResult {
  id: string;
  label: string;
  expression: string;
  passed: boolean;
  expectedFormatted: string;
  actualFormatted: string;
  errorMessage?: string;
}

export interface AssertRunSummary {
  runId: string;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  executionMs: number;
  timedOut: boolean;
  runtimeError: string | null;
  consoleLines: string[];
  results: AssertCaseResult[];
}

function escapeScriptCloseTag(source: string): string {
  return source.replace(/<\/(script)/gi, "<\\/$1");
}

function createRunId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `run_${globalThis.crypto.randomUUID()}`;
  }
  return `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Monta o script de avaliação isolado usado dentro do Web Worker ou do iframe sandboxed.
 * Usa comparação estrutural profunda determinística (JSON-safe + NaN/Object/Array)
 * e executa sem eval()/new Function() para compatibilidade estrita com CSP sem 'unsafe-eval'.
 */
export function buildAssertHarnessCode(
  userCode: string,
  testCases: readonly LessonTestCase[],
  runId: string,
  postExpr: string,
): string {
  const serializedRunId = JSON.stringify(runId);
  const serializedCases = JSON.stringify(
    testCases.map((tc) => ({
      id: tc.id,
      label: tc.label,
      expression: tc.expression,
      expected: tc.expected,
    })),
  );

  const caseEvaluators = testCases
    .map((tc) => {
      const id = JSON.stringify(tc.id);
      const label = JSON.stringify(tc.label);
      const exprText = JSON.stringify(tc.expression);
      const expected = JSON.stringify(tc.expected);
      return `      (function() {
        var __expected = ${expected};
        try {
          var __actual = (${tc.expression});
          var __ok = __coditDeepEqual(__actual, __expected);
          return {
            id: ${id},
            label: ${label},
            expression: ${exprText},
            passed: __ok,
            expectedFormatted: __coditFormatValue(__expected),
            actualFormatted: __coditFormatValue(__actual)
          };
        } catch (err) {
          return {
            id: ${id},
            label: ${label},
            expression: ${exprText},
            passed: false,
            expectedFormatted: __coditFormatValue(__expected),
            actualFormatted: "erro",
            errorMessage: __coditErrorText(err)
          };
        }
      })()`;
    })
    .join(",\n");

  const buildHead = (userCodeStart: number) => `(function() {
  var RUN_ID = ${serializedRunId};
  var CASES = ${serializedCases};
  var USER_CODE_START = ${userCodeStart};
  var USER_CODE_LINES = ${userCode.split("\n").length};
${LESSON_CONSOLE_SOURCE}${LOOP_TICK_SOURCE}
  var ${LOOP_TICK_NAME} = __coditCreateTick(${LESSON_LOOP_LIMIT_MS}, function() {}, function() {});

  function formatValue(val) {
    return __coditInspect(val, 1, []);
  }

  /** "TypeError: ... (linha 3)", contando as linhas a partir do código do aluno. */
  function errorText(err) {
    if (!err || !err.message) return __coditFormat([err]);
    var text = (err.name && err.name !== "Error" ? err.name + ": " : "") + err.message;
    var frames = /blob:[^\\s)]+?:(\\d+):\\d+/g;
    var frame;
    while ((frame = frames.exec(String(err.stack || "")))) {
      var line = Number(frame[1]) - USER_CODE_START;
      if (line >= 1 && line <= USER_CODE_LINES) return text + " (linha " + line + ")";
    }
    return text;
  }

  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (
      typeof a === "number" &&
      typeof b === "number" &&
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= 1e-9
    ) {
      return true;
    }
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (var i = 0; i < a.length; i += 1) {
        if (!deepEqual(a[i], b[i])) return false;
      }
      return true;
    }
    if (typeof a === "object") {
      var keysA = Object.keys(a);
      var keysB = Object.keys(b);
      if (keysA.length !== keysB.length) return false;
      for (var j = 0; j < keysA.length; j += 1) {
        var k = keysA[j];
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEqual(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  }

  var start = Date.now();
  var results = [];
  var runtimeError = null;

  try {
    var evaluated = ${USER_CODE_MARKER}`;
  const tail = `
      return [
${caseEvaluators}
      ];
    })(safeConsole, deepEqual, formatValue, errorText);

    if (Array.isArray(evaluated)) {
      results = evaluated;
    } else {
      runtimeError = "O código retornou antes da avaliação dos casos de teste.";
      results = CASES.map(function(tc) {
        return {
          id: tc.id,
          label: tc.label,
          expression: tc.expression,
          passed: false,
          expectedFormatted: formatValue(tc.expected),
          actualFormatted: "não executado",
          errorMessage: runtimeError
        };
      });
    }
  } catch (err) {
    runtimeError = errorText(err);
    results = CASES.map(function(tc) {
      return {
        id: tc.id,
        label: tc.label,
        expression: tc.expression,
        passed: false,
        expectedFormatted: formatValue(tc.expected),
        actualFormatted: "não executado",
        errorMessage: runtimeError
      };
    });
  }

  var executionMs = Math.max(0, Date.now() - start);
  ${postExpr}({
    source: ${JSON.stringify(LESSON_RUNNER_SOURCE)},
    runId: RUN_ID,
    executionMs: executionMs,
    runtimeError: runtimeError,
    consoleLines: consoleLines,
    results: results
  });
})();`;

  // A quantidade de linhas antes do código do aluno não muda com o número escrito nela.
  const userCodeStart = buildHead(0).split("\n").length - 1;
  return buildHead(userCodeStart) + guardLoops(userCode) + tail;
}

/** Erro que impediu o Worker de rodar (em geral, de sintaxe), com a linha do aluno. */
export function describeWorkerError(
  message: string,
  line: number,
  script: string,
  userCode: string,
): string {
  const text = message.replace(/^Uncaught /, "") || "Erro inesperado ao executar o código.";
  const codeAt = script.indexOf(USER_CODE_MARKER) + USER_CODE_MARKER.length;
  const userLine = line - (script.slice(0, codeAt).split("\n").length - 1);
  if (userLine >= 1 && userLine <= userCode.split("\n").length) return `${text} (linha ${userLine})`;
  return text.startsWith("SyntaxError")
    ? "SyntaxError: confira chaves, parênteses e aspas: falta fechar ou sobra algum."
    : text;
}

export function buildAssertWorkerScript(
  userCode: string,
  testCases: readonly LessonTestCase[],
  runId: string,
): string {
  return buildAssertHarnessCode(userCode, testCases, runId, "self.postMessage");
}

/** Tag que engole o resto da página enquanto não é fechada. */
function findUnclosedTag(html: string): string | null {
  const count = (pattern: string) => html.match(new RegExp(pattern, "gi"))?.length ?? 0;
  return (
    ["script", "style", "textarea", "title"].find(
      (tag) => count(`<${tag}[\\s>]`) > count(`</${tag}\\s*>`),
    ) ?? null
  );
}

export function buildAssertIframeDocument(
  userCode: string,
  testCases: readonly LessonTestCase[],
  runId: string,
  /** HTML/CSS do aluno (lições HTML): todo o conteúdo do body. */
  bodyHtml?: string,
): string {
  const harness = escapeScriptCloseTag(
    buildAssertHarnessCode(
      userCode,
      testCases,
      runId,
      '(function(p){ if (window.parent && window.parent !== window) window.parent.postMessage(p, "*"); })',
    ),
  );

  const serializedRunId = JSON.stringify(runId);
  const serializedCases = escapeScriptCloseTag(
    JSON.stringify(
      testCases.map((tc) => ({
        id: tc.id,
        label: tc.label,
        expression: tc.expression,
        expected: tc.expected,
      })),
    ),
  );
  const unclosedTag = findUnclosedTag(bodyHtml ?? "");

  // Os testes ficam no <head>, fora do alcance de uma tag que o aluno não fechou, e
  // rodam depois do evento "load", para valer também o código em `window.onload`.
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline';${bodyHtml !== undefined ? " style-src 'unsafe-inline'; img-src data:;" : ""}" />
    <script>
    (function() {
${LESSON_CONSOLE_SOURCE}${ERROR_LOCATION_SOURCE}${LOOP_TICK_SOURCE}
      window.__coditConsoleLines = consoleLines;
      Object.assign(console, safeConsole);
      window.${LOOP_TICK_NAME} = __coditCreateTick(${LESSON_LOOP_LIMIT_MS}, function(run) { setTimeout(run, 0); }, function() {});
${
  unclosedTag
    ? `      write("warn", "A tag <${unclosedTag}> foi aberta e não foi fechada: tudo depois dela deixou de ser página.");`
    : ""
}
      window.addEventListener("error", function(ev) {
        if (__coditReadProbe(ev)) return;
        var msg = __coditErrorText(ev);
        var cases = ${serializedCases};
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            source: ${JSON.stringify(LESSON_RUNNER_SOURCE)},
            runId: ${serializedRunId},
            executionMs: 0,
            runtimeError: msg,
            consoleLines: consoleLines,
            results: cases.map(function(tc) {
              return {
                id: tc.id,
                label: tc.label,
                expression: tc.expression,
                passed: false,
                expectedFormatted: JSON.stringify(tc.expected),
                actualFormatted: "não executado",
                errorMessage: msg
              };
            })
          }, "*");
        }
      });
      window.addEventListener("load", function() {
        setTimeout(function() { window.__coditRunTests(); }, 0);
      });
    })();
    </script>
    ${LINE_PROBE_SCRIPT}
    <script>
window.__coditRunTests = function() {
${harness}
};
    </script>
  </head>
  <body>
${prepareInlineScripts(bodyHtml ?? "")}
  </body>
</html>`;
}

export function buildTimeoutSummary(
  runId: string,
  testCases: readonly LessonTestCase[],
  timeoutMs: number,
  message = `Tempo limite excedido (${Math.round(timeoutMs / 1000)}s). Verifique possíveis loops infinitos no seu código.`,
): AssertRunSummary {
  return {
    runId,
    passed: false,
    passedCount: 0,
    totalCount: testCases.length,
    executionMs: timeoutMs,
    timedOut: true,
    runtimeError: message,
    consoleLines: [],
    results: testCases.map((tc) => ({
      id: tc.id,
      label: tc.label,
      expression: tc.expression,
      passed: false,
      expectedFormatted: JSON.stringify(tc.expected),
      actualFormatted: "timeout",
      errorMessage: message,
    })),
  };
}

export function normalizeRunnerPayload(
  raw: unknown,
  expectedRunId: string,
  testCases: readonly LessonTestCase[],
): AssertRunSummary | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const payload = raw as Record<string, unknown>;
  if (
    payload.source !== LESSON_RUNNER_SOURCE ||
    payload.runId !== expectedRunId
  ) {
    return null;
  }

  const rawResults = Array.isArray(payload.results) ? payload.results : [];
  const results: AssertCaseResult[] = rawResults
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item, idx) => {
      const fallback = testCases[idx];
      return {
        id: typeof item.id === "string" ? item.id : (fallback?.id ?? `c${idx + 1}`),
        label: typeof item.label === "string" ? item.label : (fallback?.label ?? `Caso ${idx + 1}`),
        expression:
          typeof item.expression === "string"
            ? item.expression
            : (fallback?.expression ?? ""),
        passed: Boolean(item.passed),
        expectedFormatted:
          typeof item.expectedFormatted === "string" ? item.expectedFormatted : "",
        actualFormatted:
          typeof item.actualFormatted === "string" ? item.actualFormatted : "",
        ...(typeof item.errorMessage === "string" && item.errorMessage
          ? { errorMessage: item.errorMessage }
          : {}),
      };
    });

  const passedCount = results.filter((item) => item.passed).length;
  const totalCount = testCases.length;
  const runtimeError =
    typeof payload.runtimeError === "string" && payload.runtimeError.trim()
      ? payload.runtimeError
      : null;

  return {
    runId: expectedRunId,
    passed: runtimeError === null && totalCount > 0 && passedCount === totalCount,
    passedCount,
    totalCount,
    executionMs:
      typeof payload.executionMs === "number" && Number.isFinite(payload.executionMs)
        ? Math.max(0, Math.round(payload.executionMs))
        : 0,
    timedOut: false,
    runtimeError,
    consoleLines: Array.isArray(payload.consoleLines)
      ? payload.consoleLines.filter((line): line is string => typeof line === "string")
      : [],
    results,
  };
}

function runWithWebWorker(
  userCode: string,
  testCases: readonly LessonTestCase[],
  runId: string,
  timeoutMs: number,
): Promise<AssertRunSummary> {
  return new Promise((resolve) => {
    const workerScript = buildAssertWorkerScript(userCode, testCases, runId);
    const blob = new Blob([workerScript], { type: "application/javascript" });
    const blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);

    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(buildTimeoutSummary(runId, testCases, timeoutMs));
    }, timeoutMs);

    worker.onmessage = (event: MessageEvent) => {
      if (settled) return;
      const normalized = normalizeRunnerPayload(event.data, runId, testCases);
      if (!normalized) return;
      settled = true;
      cleanup();
      resolve(normalized);
    };

    worker.onerror = (event: ErrorEvent) => {
      // Erro do código do aluno: sem preventDefault ele sobe como erro global da página (telemetria).
      event.preventDefault();
      if (settled) return;
      settled = true;
      cleanup();
      const message = describeWorkerError(event.message, event.lineno, workerScript, userCode);
      resolve({
        runId,
        passed: false,
        passedCount: 0,
        totalCount: testCases.length,
        executionMs: 0,
        timedOut: false,
        runtimeError: message,
        consoleLines: [],
        results: testCases.map((tc) => ({
          id: tc.id,
          label: tc.label,
          expression: tc.expression,
          passed: false,
          expectedFormatted: JSON.stringify(tc.expected),
          actualFormatted: "erro",
          errorMessage: message,
        })),
      });
    };
  });
}

function runWithSandboxedIframe(
  userCode: string,
  testCases: readonly LessonTestCase[],
  runId: string,
  timeoutMs: number,
  bodyHtml?: string,
): Promise<AssertRunSummary> {
  return new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.display = "none";

    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      cancelDelivery();
      window.removeEventListener("message", handleMessage);
      iframe.remove();
    };

    const handleMessage = (event: MessageEvent) => {
      if (settled) return;
      if (!iframe.contentWindow || event.source !== iframe.contentWindow) return;
      const normalized = normalizeRunnerPayload(event.data, runId, testCases);
      if (!normalized) return;
      settled = true;
      cleanup();
      resolve(normalized);
    };

    const giveUp = (message?: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(buildTimeoutSummary(runId, testCases, timeoutMs, message));
    };

    window.addEventListener("message", handleMessage);
    let cancelDelivery = () => {};
    // Até o documento chegar ao iframe, a demora é da rede, e não do código do aluno.
    let timer = setTimeout(
      () =>
        giveUp(
          "Não foi possível abrir a página isolada dos testes. Verifique sua conexão e execute de novo.",
        ),
      LESSON_FRAME_LOAD_TIMEOUT_MS,
    );
    cancelDelivery = loadSandboxDocument(
      iframe,
      buildAssertIframeDocument(userCode, testCases, runId, bodyHtml),
      resolveSandboxHosts(),
      () => {
        clearTimeout(timer);
        timer = setTimeout(giveUp, timeoutMs);
      },
    );
    document.body.appendChild(iframe);
  });
}

/**
 * Executa os casos de teste de uma lição JavaScript com isolamento e timeout (4s).
 * Prioriza Web Worker isolado (permite encerrar loops infinitos via worker.terminate())
 * com fallback automático para iframe sandboxed via postMessage.
 */
export async function runLessonAssertions(
  userCode: string,
  testCases: readonly LessonTestCase[],
  timeoutMs: number = LESSON_ASSERT_TIMEOUT_MS,
): Promise<AssertRunSummary> {
  const runId = createRunId();

  if (typeof window === "undefined") {
    return buildTimeoutSummary(runId, testCases, timeoutMs);
  }

  if (
    typeof Worker !== "undefined" &&
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function"
  ) {
    try {
      return await runWithWebWorker(userCode, testCases, runId, timeoutMs);
    } catch {
      // Fallback para iframe sandboxed caso Blob Worker seja bloqueado pelo ambiente
    }
  }

  return runWithSandboxedIframe(userCode, testCases, runId, timeoutMs);
}

/**
 * Executa lições HTML/CSS: o HTML do aluno é renderizado no iframe sandboxed e cada
 * caso avalia uma expressão sobre `document` (ex.: `document.querySelector("h1").textContent`).
 */
export async function runHtmlLessonAssertions(
  userHtml: string,
  testCases: readonly LessonTestCase[],
  timeoutMs: number = LESSON_ASSERT_TIMEOUT_MS,
): Promise<AssertRunSummary> {
  const runId = createRunId();
  if (typeof window === "undefined") {
    return buildTimeoutSummary(runId, testCases, timeoutMs);
  }
  return runWithSandboxedIframe("", testCases, runId, timeoutMs, userHtml);
}

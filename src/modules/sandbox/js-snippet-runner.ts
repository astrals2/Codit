import { CONSOLE_FORMAT_SOURCE, WORKER_DIALOGS_SOURCE } from "@/modules/sandbox/console-format";
import { loadSandboxDocument } from "@/modules/sandbox/sandbox-origin";

/**
 * Executor de trechos JavaScript do chat (código de terceiros).
 *
 * O código nunca roda no documento do app: um iframe `sandbox="allow-scripts"`
 * (origem opaca, no host externo ou em `srcdoc`) cria um Web Worker a partir de
 * um blob e o código chega ao worker por `postMessage`, carregado com
 * `importScripts(blob:)`. Erro de sintaxe vira mensagem, laço infinito não trava
 * a página (o worker roda em outra thread) e o watchdog remove o iframe.
 */

export const SNIPPET_SOURCE = "codit-chat-snippet";
export const SNIPPET_EXECUTION_TIMEOUT_MS = 5000;
export const SNIPPET_BOOTSTRAP_TIMEOUT_MS = 10000;
export const SNIPPET_MAX_OUTPUT_CHARS = 8 * 1024;

export interface JsSnippetResult {
  lines: string[];
  error: string | null;
  truncated: boolean;
  timedOut: boolean;
}

export interface RunJsSnippetOptions {
  timeoutMs?: number;
  bootstrapTimeoutMs?: number;
}

function createSnippetRunId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `snip_${globalThis.crypto.randomUUID()}`;
  }
  return `snip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Script do worker: captura `console`, acompanha timers pendentes e avisa o fim
 * quando não sobra timer. O código do usuário não entra neste texto.
 */
export function buildSnippetWorkerSource(maxChars: number = SNIPPET_MAX_OUTPUT_CHARS): string {
  return `(function () {
  var SOURCE = ${JSON.stringify(SNIPPET_SOURCE)};
  var MAX_CHARS = ${Math.max(256, Math.floor(maxChars))};
  var runId = null;
  var lines = [];
  var used = 0;
  var truncated = false;
  var finished = false;
  var pending = 0;
  var scheduled = false;
  var ids = {};
  var nativeSetTimeout = self.setTimeout.bind(self);
  var nativeClearTimeout = self.clearTimeout.bind(self);
  var nativeSetInterval = self.setInterval.bind(self);
  var nativeClearInterval = self.clearInterval.bind(self);

${CONSOLE_FORMAT_SOURCE}${WORKER_DIALOGS_SOURCE}  function errorText(err) {
    if (err && typeof err === "object" && "message" in err) {
      return (err.name ? err.name + ": " : "") + String(err.message);
    }
    return __coditFormat([err]);
  }
  function push(level, text) {
    if (truncated || finished) return;
    var line = (level === "warn" ? "[aviso] " : level === "error" ? "[erro] " : "") + text;
    if (used + line.length + 1 > MAX_CHARS) {
      truncated = true;
      return;
    }
    used += line.length + 1;
    lines.push(line);
  }
  function finish(error) {
    if (finished) return;
    finished = true;
    self.postMessage({ source: SOURCE, runId: runId, lines: lines, error: error, truncated: truncated });
  }
  function maybeFinish() {
    if (finished || scheduled || pending > 0) return;
    scheduled = true;
    nativeSetTimeout(function () {
      scheduled = false;
      if (pending === 0) finish(null);
    }, 0);
  }
  function release(id) {
    if (ids[id]) {
      delete ids[id];
      pending -= 1;
    }
  }

  Object.assign(console, __coditConsole(push, function () { lines = []; used = 0; }));
  Object.assign(self, __coditDialogs(console));

  self.setTimeout = function (fn, ms) {
    var extra = Array.prototype.slice.call(arguments, 2);
    pending += 1;
    var id = nativeSetTimeout(function () {
      release(id);
      try {
        if (typeof fn === "function") fn.apply(null, extra);
      } finally {
        maybeFinish();
      }
    }, ms);
    ids[id] = true;
    return id;
  };
  self.clearTimeout = function (id) {
    release(id);
    nativeClearTimeout(id);
    maybeFinish();
  };
  self.setInterval = function (fn, ms) {
    var extra = Array.prototype.slice.call(arguments, 2);
    pending += 1;
    var id = nativeSetInterval(function () {
      if (typeof fn === "function") fn.apply(null, extra);
    }, ms);
    ids[id] = true;
    return id;
  };
  self.clearInterval = function (id) {
    release(id);
    nativeClearInterval(id);
    maybeFinish();
  };

  self.addEventListener("error", function (event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    finish(event && event.error ? errorText(event.error) : (event && event.message) || "Erro ao executar o código.");
  });
  self.addEventListener("unhandledrejection", function (event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    finish(errorText(event ? event.reason : "Promise rejeitada."));
  });

  self.onmessage = function (event) {
    var data = event && event.data;
    if (!data || typeof data.code !== "string" || runId !== null) return;
    runId = data.runId;
    var url = URL.createObjectURL(new Blob([data.code], { type: "application/javascript" }));
    try {
      importScripts(url);
    } catch (err) {
      finish(errorText(err));
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    maybeFinish();
  };
})();`;
}

/** Documento do iframe opaco: recebe o worker e o código do app (janela pai). */
export function buildSnippetBridgeDocument(): string {
  const csp = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:;";
  return `<!doctype html><html><head><meta charset="utf-8" /><meta http-equiv="Content-Security-Policy" content="${csp}" /></head><body><script>
(function () {
  var started = false;
  function reply(payload) { window.parent.postMessage(payload, "*"); }
  window.addEventListener("message", function (ev) {
    if (!ev || ev.source !== window.parent || started) return;
    var d = ev.data;
    if (!d || d.__coditSnippet !== "run" || typeof d.workerSource !== "string") return;
    started = true;
    try {
      var url = URL.createObjectURL(new Blob([d.workerSource], { type: "application/javascript" }));
      var worker = new Worker(url);
      worker.onmessage = function (e) { reply({ __coditSnippet: "result", payload: e.data }); };
      worker.onerror = function (e) {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        reply({ __coditSnippet: "error", message: (e && e.message) || "Erro ao executar o código." });
      };
      worker.postMessage({ code: d.code, runId: d.runId });
    } catch (err) {
      reply({ __coditSnippet: "error", message: err && err.message ? String(err.message) : "Não foi possível iniciar o executor isolado." });
    }
  });
  reply({ __coditSnippet: "ready" });
})();
</script></body></html>`;
}

interface SnippetWorkerPayload {
  source?: unknown;
  runId?: unknown;
  lines?: unknown;
  error?: unknown;
  truncated?: unknown;
}

/** Valida o resultado vindo do iframe (dado não confiável). */
export function normalizeSnippetPayload(
  raw: unknown,
  runId: string,
): JsSnippetResult | null {
  if (typeof raw !== "object" || raw === null) return null;
  const payload = raw as SnippetWorkerPayload;
  if (payload.source !== SNIPPET_SOURCE || payload.runId !== runId) return null;
  const lines = Array.isArray(payload.lines)
    ? payload.lines.filter((line): line is string => typeof line === "string")
    : [];
  return {
    lines,
    error: typeof payload.error === "string" && payload.error.trim() ? payload.error : null,
    truncated: payload.truncated === true,
    timedOut: false,
  };
}

/** Roda JavaScript isolado. Resolve sempre (erro vira `error`). */
export function runJavaScriptSnippet(
  code: string,
  options: RunJsSnippetOptions = {},
): Promise<JsSnippetResult> {
  const timeoutMs = options.timeoutMs ?? SNIPPET_EXECUTION_TIMEOUT_MS;
  const bootstrapTimeoutMs = options.bootstrapTimeoutMs ?? SNIPPET_BOOTSTRAP_TIMEOUT_MS;

  if (typeof window === "undefined" || typeof document === "undefined" || !document.body) {
    return Promise.resolve({
      lines: [],
      error: "Executor indisponível neste ambiente.",
      truncated: false,
      timedOut: false,
    });
  }

  return new Promise((resolve) => {
    const runId = createSnippetRunId();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.setAttribute("tabindex", "-1");
    iframe.style.display = "none";

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelDelivery: () => void = () => undefined;

    const settle = (result: JsSnippetResult) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      cancelDelivery();
      iframe.remove();
      resolve(result);
    };

    const armTimer = (ms: number, timedOut: boolean, message: string) => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        settle({ lines: [], error: message, truncated: false, timedOut });
      }, ms);
    };

    function onMessage(event: MessageEvent) {
      if (settled || !iframe.contentWindow || event.source !== iframe.contentWindow) return;
      const data = event.data as { __coditSnippet?: string; payload?: unknown; message?: unknown } | null;
      if (!data || typeof data !== "object") return;
      if (data.__coditSnippet === "ready") {
        armTimer(
          timeoutMs,
          true,
          `Tempo limite de ${Math.round(timeoutMs / 1000)}s excedido. Há um laço infinito?`,
        );
        iframe.contentWindow.postMessage(
          { __coditSnippet: "run", workerSource: buildSnippetWorkerSource(), code, runId },
          "*",
        );
        return;
      }
      if (data.__coditSnippet === "result") {
        const normalized = normalizeSnippetPayload(data.payload, runId);
        if (normalized) settle(normalized);
        return;
      }
      if (data.__coditSnippet === "error") {
        settle({
          lines: [],
          error: typeof data.message === "string" ? data.message : "Erro ao executar o código.",
          truncated: false,
          timedOut: false,
        });
      }
    }

    window.addEventListener("message", onMessage);
    armTimer(bootstrapTimeoutMs, false, "O executor isolado não respondeu. Tente de novo.");
    cancelDelivery = loadSandboxDocument(iframe, buildSnippetBridgeDocument());
    document.body.appendChild(iframe);
  });
}

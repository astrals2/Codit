import { loadSandboxDocument } from "@/modules/sandbox/sandbox-origin";
import { stripTerminalCodes } from "@/modules/sandbox/terminal-text";
import {
  hasPyodideAssetsInMemory,
  loadPyodideAssets,
  type PyodideAssetBundle,
} from "@/modules/sandbox/pyodide-assets";
import {
  LESSON_RUNNER_SOURCE,
  buildTimeoutSummary,
  normalizeRunnerPayload,
  type AssertRunSummary,
} from "@/modules/learning/assert-runner";
import type { LessonTestCase } from "@/modules/learning/learning-schemas";

export const PYODIDE_VERSION = "0.27.4";
export const PYODIDE_CDN_BASE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
/** Caminho servido pelo build web (scripts/copy-pyodide.mjs); desktop/Android usam o CDN. */
export const PYODIDE_SELF_HOSTED_PATH = `/pyodide/v${PYODIDE_VERSION}/full/`;

/**
 * Base do runtime Pyodide: no build web serve do próprio domínio (redes escolares
 * costumam bloquear CDNs); o worker cai para o CDN se o arquivo local falhar.
 */
export function resolvePyodideBase(
  selfHosted: boolean = process.env.NEXT_PUBLIC_PYODIDE_SELF_HOSTED === "1",
  origin: string | null = typeof window !== "undefined" ? window.location.origin : null,
): string {
  if (!selfHosted || !origin || !/^https?:\/\//.test(origin)) {
    return PYODIDE_CDN_BASE;
  }
  return `${origin}${PYODIDE_SELF_HOSTED_PATH}`;
}
export const PYODIDE_WORKER_URL = "/workers/pyodide-runner.worker.js";
export const PYODIDE_SANDBOX_SOURCE = "codit-pyodide-sandbox";
/** RN-202: Watchdog obrigatório de 5s com worker.terminate(). */
export const PYODIDE_EXECUTION_TIMEOUT_MS = 5000;
/** Orçamento de download/boot inicial do WASM antes do código começar a rodar. */
export const PYODIDE_BOOTSTRAP_TIMEOUT_MS = 45000;
export const PYODIDE_BOOTSTRAP_ERROR_MESSAGE =
  "Não foi possível iniciar o ambiente Python. Verifique sua conexão.";
/** Limite máximo de captura de stdout/stderr por execução (16 KB). */
export const PYODIDE_MAX_OUTPUT_BYTES = 16 * 1024;
/** Espera de `time.sleep` não conta como laço infinito, até este total por execução. */
export const PYODIDE_SLEEP_BUDGET_MS = 60_000;
/** Prazo para o programa parar sozinho depois de pedir uma resposta. */
const PYODIDE_PAUSE_GRACE_MS = 400;
const LIVE_OUTPUT_INTERVAL_MS = 50;

export type PyodideLoadStage =
  | "idle"
  | "downloading"
  | "initializing"
  | "running"
  | "ready"
  | "error";

export interface PyodideLoadProgress {
  stage: PyodideLoadStage;
  percent: number;
  label: string;
}

export interface PyodideExecResult {
  runId: string;
  stdout: string;
  stderr: string;
  truncated: boolean;
  executionMs: number;
  timedOut: boolean;
  bootstrapError?: boolean | undefined;
  runtimeError: string | null;
  /** O programa parou num `input()` com esta pergunta e espera a resposta. */
  question?: string | null | undefined;
}

export interface PyodideWorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent | ErrorEvent) => void,
  ): void;
  removeEventListener(
    type: "message" | "error",
    listener: (event: MessageEvent | ErrorEvent) => void,
  ): void;
}

export interface RunPythonOptions {
  timeoutMs?: number | undefined;
  bootstrapTimeoutMs?: number | undefined;
  cdnBase?: string | undefined;
  /** Mapa opcional de arquivos do projeto para permitir `import utils` / pacotes locais. */
  files?: Record<string, string> | undefined;
  /** Caminho do arquivo principal dentro de `files` (ex.: `main.py`). */
  entryFile?: string | undefined;
  onProgress?: ((progress: PyodideLoadProgress) => void) | undefined;
  workerFactory?: (() => PyodideWorkerLike) | undefined;
}

export interface RunPythonProgramOptions extends RunPythonOptions {
  /**
   * Respostas já digitadas para `input()`. O programa recomeça do início com elas e
   * para na próxima pergunta. Sem este campo, `input()` explica que não funciona ali.
   */
  answers?: readonly string[] | undefined;
  /** Mesma semente a cada recomeço, para os sorteios não mudarem no meio do programa. */
  seed?: number | undefined;
  /** Tudo o que saiu até agora, enquanto o programa roda. */
  onOutput?: ((stdout: string) => void) | undefined;
  signal?: AbortSignal | undefined;
}

function createPyodideRunId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `pyrun_${globalThis.crypto.randomUUID()}`;
  }
  return `pyrun_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function truncateOutputToByteLimit(
  value: string,
  maxBytes: number = PYODIDE_MAX_OUTPUT_BYTES,
): { text: string; truncated: boolean } {
  if (typeof TextEncoder !== "undefined") {
    const encoder = new TextEncoder();
    const encoded = encoder.encode(value);
    if (encoded.byteLength <= maxBytes) {
      return { text: value, truncated: false };
    }
    const decoder = new TextDecoder("utf-8", { fatal: false });
    return {
      text: decoder.decode(encoded.slice(0, maxBytes)),
      truncated: true,
    };
  }
  if (value.length <= maxBytes) {
    return { text: value, truncated: false };
  }
  return { text: value.slice(0, maxBytes), truncated: true };
}

let sharedWorker: PyodideWorkerLike | null = null;

function createSandboxedIframePyodideWorker(): PyodideWorkerLike {
  const listeners: Record<"message" | "error", Set<(event: MessageEvent | ErrorEvent) => void>> = {
    message: new Set(),
    error: new Set(),
  };
  const pendingMessages: unknown[] = [];
  let ready = false;
  let terminated = false;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.display = "none";

  const pyodideBase = resolvePyodideBase();
  const pyodideSources =
    pyodideBase === PYODIDE_CDN_BASE ? PYODIDE_CDN_BASE : `${pyodideBase} ${PYODIDE_CDN_BASE}`;
  // `blob:` em script-src: o worker carrega pyodide.js/pyodide.asm.js a partir
  // dos bytes que o app já baixou (pyodide-assets.ts), sem nova ida à rede.
  const bridgeCsp = `default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob: ${pyodideSources}; worker-src blob:; connect-src ${pyodideSources};`;

  loadSandboxDocument(iframe, `<!doctype html><html><head><meta charset="utf-8" /><meta http-equiv="Content-Security-Policy" content="${bridgeCsp}" /></head><body><script>
(function(){
  var worker = null;
  var queue = [];
  // Os bytes do runtime são transferidos (não copiados) para o worker.
  function sendToWorker(payload) {
    var transfer = [];
    var files = payload && payload.assets && payload.assets.files;
    if (files && typeof files === "object") {
      Object.keys(files).forEach(function (key) {
        if (files[key] instanceof ArrayBuffer) transfer.push(files[key]);
      });
    }
    worker.postMessage(payload, transfer);
  }
  window.addEventListener("message", function(ev) {
    // Só o app (janela pai) fala com a ponte; outros iframes sandbox não.
    if (!ev || ev.source !== window.parent) return;
    var d = ev.data;
    if (!d || typeof d !== "object") return;
    if (d.__coditBridge === "init" && typeof d.workerSource === "string") {
      try {
        var blob = new Blob([d.workerSource], { type: "application/javascript" });
        var url = URL.createObjectURL(blob);
        worker = new Worker(url);
        worker.onmessage = function(e) {
          window.parent.postMessage({ __coditBridge: "msg", payload: e.data }, "*");
        };
        worker.onerror = function(e) {
          window.parent.postMessage({ __coditBridge: "err", message: (e && e.message) || "Erro no Web Worker do Pyodide." }, "*");
        };
        while (queue.length > 0) {
          sendToWorker(queue.shift());
        }
      } catch (err) {
        window.parent.postMessage({ __coditBridge: "err", message: err && err.message ? String(err.message) : "Falha ao iniciar Worker isolado." }, "*");
      }
      return;
    }
    if (d.__coditBridge === "post") {
      if (worker) sendToWorker(d.payload);
      else queue.push(d.payload);
    }
  });
  window.parent.postMessage({ __coditBridge: "ready" }, "*");
})();
</script></body></html>`);

  const onWindowMessage = (event: MessageEvent) => {
    if (terminated || !iframe.contentWindow || event.source !== iframe.contentWindow) {
      return;
    }
    const data = event.data as { __coditBridge?: string; payload?: unknown; message?: string } | null;
    if (!data || typeof data !== "object" || !data.__coditBridge) {
      return;
    }
    if (data.__coditBridge === "ready") {
      void fetch(PYODIDE_WORKER_URL)
        .then((res) => {
          if (!res.ok) throw new Error("Falha ao carregar worker Pyodide.");
          return res.text();
        })
        .then((workerSource) => {
          if (terminated || !iframe.contentWindow) return;
          iframe.contentWindow.postMessage({ __coditBridge: "init", workerSource }, "*");
          ready = true;
          while (pendingMessages.length > 0) {
            iframe.contentWindow.postMessage({ __coditBridge: "post", payload: pendingMessages.shift() }, "*");
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : "Falha ao inicializar Pyodide isolado.";
          for (const cb of listeners.error) {
            cb({ message: msg } as ErrorEvent);
          }
        });
      return;
    }
    if (data.__coditBridge === "msg") {
      for (const cb of listeners.message) {
        cb({ data: data.payload } as MessageEvent);
      }
      return;
    }
    if (data.__coditBridge === "err") {
      for (const cb of listeners.error) {
        cb({ message: data.message ?? "Erro no Web Worker do Pyodide." } as ErrorEvent);
      }
    }
  };

  window.addEventListener("message", onWindowMessage);
  document.body.appendChild(iframe);

  return {
    postMessage(message: unknown) {
      if (terminated) return;
      if (ready && iframe.contentWindow) {
        iframe.contentWindow.postMessage({ __coditBridge: "post", payload: message }, "*");
      } else {
        pendingMessages.push(message);
      }
    },
    terminate() {
      if (terminated) return;
      terminated = true;
      window.removeEventListener("message", onWindowMessage);
      listeners.message.clear();
      listeners.error.clear();
      iframe.remove();
    },
    addEventListener(type, listener) {
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
  };
}

function defaultWorkerFactory(): PyodideWorkerLike {
  if (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    document.body &&
    typeof fetch === "function" &&
    window.location?.origin &&
    window.location.origin !== "null"
  ) {
    return createSandboxedIframePyodideWorker();
  }
  return new Worker(PYODIDE_WORKER_URL) as unknown as PyodideWorkerLike;
}

/** `runId` das mensagens de aquecimento (boot antecipado do interpretador). */
export const PYODIDE_WARM_RUN_ID = "codit-pyodide-warm";

/** Progresso que interessa a uma execução: o dela ou o do boot compartilhado. */
function isProgressForRun(data: Record<string, unknown>, runId: string): boolean {
  if (data.type !== "progress") return false;
  if (!data.runId || data.runId === runId) return true;
  return (
    data.runId === PYODIDE_WARM_RUN_ID &&
    data.stage !== "error" &&
    data.stage !== "running"
  );
}

/**
 * Envolve o worker: antes de qualquer mensagem, manda `warm` com os bytes do
 * runtime (quando o app já os tem). As mensagens de execução esperam esse
 * passo, então nunca disparam um segundo download dentro do sandbox.
 */
export function createWarmWorker(
  factory: () => PyodideWorkerLike = defaultWorkerFactory,
): PyodideWorkerLike {
  const worker = factory();
  const pending: unknown[] = [];
  let gateOpen = false;
  let terminated = false;
  const base = resolvePyodideBase();

  const emitProgress = (stage: PyodideLoadStage, percent: number, label: string) => {
    const event = {
      data: { type: "progress", runId: PYODIDE_WARM_RUN_ID, stage, percent, label },
    } as MessageEvent;
    for (const listener of warmListeners.get(worker) ?? []) listener(event);
  };

  void loadPyodideAssets({
    version: PYODIDE_VERSION,
    bases: [base, PYODIDE_CDN_BASE],
    onDownload: () => emitProgress("downloading", 25, "Baixando runtime Python (Pyodide)..."),
  }).then((assets: PyodideAssetBundle | null) => {
    if (terminated) return;
    worker.postMessage({
      type: "warm",
      runId: PYODIDE_WARM_RUN_ID,
      cdnBase: base,
      ...(assets ? { assets } : {}),
    });
    gateOpen = true;
    while (pending.length > 0) worker.postMessage(pending.shift());
  });

  const wrapped: PyodideWorkerLike = {
    postMessage(message: unknown) {
      if (terminated) return;
      if (gateOpen) worker.postMessage(message);
      else pending.push(message);
    },
    terminate() {
      terminated = true;
      warmListeners.delete(worker);
      worker.terminate();
    },
    addEventListener(type, listener) {
      if (type === "message") {
        const set = warmListeners.get(worker) ?? new Set();
        set.add(listener);
        warmListeners.set(worker, set);
      }
      worker.addEventListener(type, listener);
    },
    removeEventListener(type, listener) {
      if (type === "message") warmListeners.get(worker)?.delete(listener);
      worker.removeEventListener(type, listener);
    },
  };
  return wrapped;
}

const warmListeners = new WeakMap<
  PyodideWorkerLike,
  Set<(event: MessageEvent | ErrorEvent) => void>
>();

function getOrCreateSharedWorker(
  factory?: () => PyodideWorkerLike,
): { worker: PyodideWorkerLike; isShared: boolean } {
  if (factory) {
    return { worker: factory(), isShared: false };
  }
  if (!sharedWorker) {
    sharedWorker = createWarmWorker();
  }
  return { worker: sharedWorker, isShared: true };
}

// ---------------------------------------------------------------------------
// Aquecimento: telas com Python pedem o runtime pronto antes do clique.
// ---------------------------------------------------------------------------
let warmDemand = 0;
let rewarmTimer: ReturnType<typeof setTimeout> | null = null;
let idleReleaseTimer: ReturnType<typeof setTimeout> | null = null;
/** Sem tela de Python por este tempo, o interpretador é liberado (memória). */
const PYODIDE_IDLE_RELEASE_MS = 5 * 60 * 1000;

function prefersSavingData(): boolean {
  if (typeof navigator === "undefined") return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

function scheduleWarm(delayMs: number): void {
  if (typeof window === "undefined" || typeof Worker === "undefined") return;
  if (rewarmTimer !== null) clearTimeout(rewarmTimer);
  rewarmTimer = setTimeout(() => {
    rewarmTimer = null;
    if (warmDemand <= 0 || sharedWorker) return;
    // Economia de dados: só aquece se o runtime já estiver em memória.
    if (prefersSavingData() && !hasPyodideAssetsInMemory()) return;
    sharedWorker = createWarmWorker();
  }, delayMs);
}

/**
 * Pede o Python pronto enquanto a tela estiver aberta. Devolve a função que
 * libera o pedido. Depois de um tempo limite ou troca de projeto, um
 * interpretador novo já sobe em seguida.
 */
export function retainPythonRuntime(): () => void {
  warmDemand += 1;
  if (idleReleaseTimer !== null) {
    clearTimeout(idleReleaseTimer);
    idleReleaseTimer = null;
  }
  scheduleWarm(400);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    warmDemand = Math.max(0, warmDemand - 1);
    if (warmDemand === 0) {
      if (idleReleaseTimer !== null) clearTimeout(idleReleaseTimer);
      idleReleaseTimer = setTimeout(() => {
        idleReleaseTimer = null;
        if (warmDemand === 0) resetPyodideWorker();
      }, PYODIDE_IDLE_RELEASE_MS);
    }
  };
}

/**
 * Descarta o interpretador atual (estado limpo entre projetos) e, se alguma
 * tela ainda usa Python, sobe outro já aquecido.
 */
export function resetPyodideWorker(): void {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
  if (warmDemand > 0) scheduleWarm(150);
}

function terminateWorkerInstance(
  worker: PyodideWorkerLike,
  isShared: boolean,
): void {
  worker.terminate();
  if (isShared && sharedWorker === worker) {
    sharedWorker = null;
    // Tempo limite ou erro: deixa um reserva pronto para a próxima execução.
    if (warmDemand > 0) scheduleWarm(150);
  }
}

/**
 * Executa código Python arbitrário em Web Worker dedicado (Pyodide WASM)
 * com captura de stdout/stderr (máx. 16 KB) e watchdog de 5s (RN-202).
 */
export async function runPythonCode(
  code: string,
  options?: RunPythonProgramOptions,
): Promise<PyodideExecResult> {
  const runId = createPyodideRunId();
  const timeoutMs = options?.timeoutMs ?? PYODIDE_EXECUTION_TIMEOUT_MS;
  const bootstrapTimeoutMs =
    options?.bootstrapTimeoutMs ?? PYODIDE_BOOTSTRAP_TIMEOUT_MS;
  const emptyResult: PyodideExecResult = {
    runId,
    stdout: "",
    stderr: "",
    truncated: false,
    executionMs: 0,
    timedOut: false,
    runtimeError: null,
    question: null,
  };

  if (!options?.workerFactory && (typeof window === "undefined" || typeof Worker === "undefined")) {
    const message = "Web Worker indisponível neste ambiente.";
    return { ...emptyResult, stderr: message, bootstrapError: true, runtimeError: message };
  }

  return new Promise((resolve) => {
    const { worker, isShared } = getOrCreateSharedWorker(options?.workerFactory);
    let settled = false;
    let executionStarted = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | undefined;
    let outputTimer: ReturnType<typeof setTimeout> | undefined;
    let deadline = 0;
    let sleepBudgetMs = PYODIDE_SLEEP_BUDGET_MS;
    let output = "";
    let question: string | null = null;

    const finish = (result: Partial<PyodideExecResult>, keepWorker = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdogTimer);
      clearTimeout(outputTimer);
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      options?.signal?.removeEventListener("abort", handleAbort);
      if (!keepWorker) terminateWorkerInstance(worker, isShared);
      resolve({ ...emptyResult, ...result });
    };

    const fail = (message: string, result: Partial<PyodideExecResult>) => {
      if (settled) return;
      options?.onProgress?.({ stage: "error", percent: 0, label: message });
      finish({ stderr: message, runtimeError: message, ...result });
    };

    const armWatchdog = (ms: number, onExpire: () => void) => {
      clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(onExpire, ms);
    };

    const failToBoot = () => fail(PYODIDE_BOOTSTRAP_ERROR_MESSAGE, { bootstrapError: true });

    const stopEndlessProgram = () =>
      fail(
        `O programa passou de ${Math.round(timeoutMs / 1000)}s e foi interrompido. Verifique se algum laço (while ou for) nunca termina.`,
        { stdout: stripTerminalCodes(output), executionMs: timeoutMs, timedOut: true },
      );

    const handleAbort = () =>
      finish({ stdout: stripTerminalCodes(output), stderr: "Programa interrompido." });

    const handleLiveEvent = (type: unknown, value: unknown) => {
      if (type === "output" && typeof value === "string") {
        output += value;
        outputTimer ??= setTimeout(() => {
          outputTimer = undefined;
          options?.onOutput?.(stripTerminalCodes(output));
        }, LIVE_OUTPUT_INTERVAL_MS);
      } else if (type === "clear") {
        output = "";
      } else if (type === "sleep" && typeof value === "number") {
        const extraMs = Math.min(Math.max(value, 0), sleepBudgetMs);
        sleepBudgetMs -= extraMs;
        deadline += extraMs;
        armWatchdog(deadline - Date.now(), stopEndlessProgram);
      } else if (type === "input") {
        question = typeof value === "string" ? stripTerminalCodes(value) : "";
        // Se o próprio programa engolir a pausa, ele nunca avisa que parou.
        armWatchdog(PYODIDE_PAUSE_GRACE_MS, () =>
          finish({ stdout: stripTerminalCodes(output), question }),
        );
      }
    };

    const handleMessage = (event: MessageEvent | ErrorEvent) => {
      if (settled) return;
      const data = (event as MessageEvent).data as Record<string, unknown> | null;
      if (!data || typeof data !== "object") return;

      if (isProgressForRun(data, runId)) {
        const stage = data.stage as PyodideLoadStage;
        options?.onProgress?.({
          stage,
          percent: typeof data.percent === "number" ? data.percent : 0,
          label: typeof data.label === "string" ? data.label : "",
        });
        if (stage === "downloading" || stage === "initializing") {
          armWatchdog(bootstrapTimeoutMs, failToBoot);
        } else if (stage === "running") {
          executionStarted = true;
          deadline = Date.now() + timeoutMs;
          armWatchdog(timeoutMs, stopEndlessProgram);
        }
        return;
      }

      if (data.source !== PYODIDE_SANDBOX_SOURCE || data.runId !== runId) {
        return;
      }
      if (data.type !== undefined) {
        handleLiveEvent(data.type, data.value);
        return;
      }

      const stdoutCap = truncateOutputToByteLimit(
        typeof data.stdout === "string" ? data.stdout : "",
        PYODIDE_MAX_OUTPUT_BYTES,
      );
      const stderrCap = truncateOutputToByteLimit(
        typeof data.stderr === "string" ? data.stderr : "",
        PYODIDE_MAX_OUTPUT_BYTES,
      );
      const runtimeError =
        typeof data.runtimeError === "string" && data.runtimeError.trim()
          ? data.runtimeError
          : null;

      finish(
        {
          stdout: stripTerminalCodes(stdoutCap.text),
          stderr: stripTerminalCodes(stderrCap.text),
          truncated: Boolean(data.truncated || stdoutCap.truncated || stderrCap.truncated),
          executionMs:
            typeof data.executionMs === "number" && Number.isFinite(data.executionMs)
              ? Math.max(0, Math.round(data.executionMs))
              : 0,
          bootstrapError: !executionStarted && runtimeError !== null,
          runtimeError,
          question: typeof data.question === "string" ? stripTerminalCodes(data.question) : null,
        },
        // Falha do próprio interpretador: ele não serve mais para a próxima execução.
        data.crashed !== true,
      );
    };

    const handleError = (event: MessageEvent | ErrorEvent) => {
      // Erro do código do aluno: sem preventDefault ele sobe como erro global da página (telemetria).
      event.preventDefault();
      fail(
        (event as ErrorEvent).message ||
          (executionStarted
            ? "Erro no Web Worker do Pyodide."
            : PYODIDE_BOOTSTRAP_ERROR_MESSAGE),
        { bootstrapError: !executionStarted },
      );
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    options?.signal?.addEventListener("abort", handleAbort);
    armWatchdog(bootstrapTimeoutMs, failToBoot);

    worker.postMessage({
      type: "exec",
      runId,
      code,
      live: true,
      ...(options?.files ? { files: options.files } : {}),
      ...(options?.entryFile ? { entryFile: options.entryFile } : {}),
      ...(options?.answers ? { answers: [...options.answers] } : {}),
      ...(options?.seed !== undefined ? { seed: options.seed } : {}),
      cdnBase: options?.cdnBase ?? resolvePyodideBase(),
    });
  });
}

export const PYODIDE_TRACE_SOURCE = "codit-pyodide-trace";

export interface PyodideTraceResult {
  /** Payload bruto do worker (normalizado em `execution-trace.ts`). */
  payload: unknown;
  timedOut: boolean;
  failure: string | null;
  executionMs: number;
}

/**
 * Executa o código Python com `sys.settrace` (máx. 1.000 passos) e avalia a expressão
 * do caso de teste no mesmo namespace. Mesmo watchdog de boot/execução de `runPythonCode`.
 */
export async function runPythonTrace(
  code: string,
  expression: string,
  options?: RunPythonOptions,
): Promise<PyodideTraceResult> {
  const runId = createPyodideRunId();
  const timeoutMs = options?.timeoutMs ?? PYODIDE_EXECUTION_TIMEOUT_MS;
  const bootstrapTimeoutMs =
    options?.bootstrapTimeoutMs ?? PYODIDE_BOOTSTRAP_TIMEOUT_MS;

  if (!options?.workerFactory && (typeof window === "undefined" || typeof Worker === "undefined")) {
    return {
      payload: null,
      timedOut: false,
      failure: "Web Worker indisponível neste ambiente.",
      executionMs: 0,
    };
  }

  return new Promise((resolve) => {
    const { worker, isShared } = getOrCreateSharedWorker(options?.workerFactory);
    let settled = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (result: PyodideTraceResult, terminate: boolean) => {
      if (settled) return;
      settled = true;
      if (watchdogTimer !== null) clearTimeout(watchdogTimer);
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      if (terminate) terminateWorkerInstance(worker, isShared);
      resolve(result);
    };

    const armWatchdog = (ms: number, phase: "bootstrap" | "execution") => {
      if (watchdogTimer !== null) clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(() => {
        finish(
          phase === "bootstrap"
            ? {
                payload: null,
                timedOut: false,
                failure: PYODIDE_BOOTSTRAP_ERROR_MESSAGE,
                executionMs: 0,
              }
            : {
                payload: null,
                timedOut: true,
                failure: `Tempo limite excedido (${Math.round(timeoutMs / 1000)}s). Procure um laço que nunca termina.`,
                executionMs: timeoutMs,
              },
          true,
        );
      }, ms);
    };

    const handleMessage = (event: MessageEvent | ErrorEvent) => {
      const data = (event as MessageEvent).data as Record<string, unknown> | null;
      if (!data || typeof data !== "object") return;
      if (isProgressForRun(data, runId)) {
        options?.onProgress?.({
          stage: data.stage as PyodideLoadStage,
          percent: typeof data.percent === "number" ? data.percent : 0,
          label: typeof data.label === "string" ? data.label : "",
        });
        if (data.stage === "running") armWatchdog(timeoutMs, "execution");
        return;
      }
      if (data.source !== PYODIDE_TRACE_SOURCE || data.runId !== runId) return;
      finish(
        {
          payload: data,
          timedOut: false,
          failure:
            typeof data.failure === "string" && data.failure ? data.failure : null,
          executionMs: Number(data.executionMs) || 0,
        },
        false,
      );
    };

    const handleError = (event: MessageEvent | ErrorEvent) => {
      event.preventDefault();
      finish(
        {
          payload: null,
          timedOut: false,
          failure: (event as ErrorEvent).message || "Erro no Web Worker do Pyodide.",
          executionMs: 0,
        },
        true,
      );
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    armWatchdog(bootstrapTimeoutMs, "bootstrap");
    worker.postMessage({
      type: "trace",
      runId,
      code,
      expression,
      cdnBase: options?.cdnBase ?? resolvePyodideBase(),
    });
  });
}

/**
 * Executa asserts de lição Python no Web Worker dedicado (Pyodide),
 * reaproveitando o contrato AssertRunSummary e encerrando loops infinitos em 5s (RN-202).
 */
export async function runPythonLessonAssertions(
  userCode: string,
  testCases: readonly LessonTestCase[],
  options?: RunPythonOptions,
): Promise<AssertRunSummary> {
  const runId = createPyodideRunId();
  const timeoutMs = options?.timeoutMs ?? PYODIDE_EXECUTION_TIMEOUT_MS;
  const bootstrapTimeoutMs =
    options?.bootstrapTimeoutMs ?? PYODIDE_BOOTSTRAP_TIMEOUT_MS;

  if (!options?.workerFactory && (typeof window === "undefined" || typeof Worker === "undefined")) {
    return buildTimeoutSummary(runId, testCases, timeoutMs);
  }

  return new Promise((resolve) => {
    const { worker, isShared } = getOrCreateSharedWorker(options?.workerFactory);
    let settled = false;
    let executionStarted = false;
    let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (watchdogTimer !== null) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
    };

    const armWatchdog = (ms: number, phase: "bootstrap" | "execution") => {
      if (watchdogTimer !== null) {
        clearTimeout(watchdogTimer);
      }
      watchdogTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        terminateWorkerInstance(worker, isShared);
        if (phase === "bootstrap") {
          const message = PYODIDE_BOOTSTRAP_ERROR_MESSAGE;
          options?.onProgress?.({ stage: "error", percent: 0, label: message });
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
          return;
        }
        options?.onProgress?.({
          stage: "error",
          percent: 0,
          label: `Tempo limite excedido (${Math.round(timeoutMs / 1000)}s).`,
        });
        resolve(buildTimeoutSummary(runId, testCases, timeoutMs));
      }, ms);
    };

    const handleMessage = (event: MessageEvent | ErrorEvent) => {
      if (settled) return;
      const data = (event as MessageEvent).data as Record<string, unknown> | null;
      if (!data || typeof data !== "object") return;

      if (isProgressForRun(data, runId)) {
        const stage = data.stage as PyodideLoadStage;
        options?.onProgress?.({
          stage,
          percent: typeof data.percent === "number" ? data.percent : 0,
          label: typeof data.label === "string" ? data.label : "",
        });
        if (stage === "downloading" || stage === "initializing") {
          armWatchdog(bootstrapTimeoutMs, "bootstrap");
        } else if (stage === "running") {
          executionStarted = true;
          armWatchdog(timeoutMs, "execution");
        }
        return;
      }

      if (data.source !== LESSON_RUNNER_SOURCE) {
        return;
      }

      const normalized = normalizeRunnerPayload(data, runId, testCases);
      if (!normalized) return;
      settled = true;
      cleanup();
      resolve(normalized);
    };

    const handleError = (event: MessageEvent | ErrorEvent) => {
      // Erro do código do aluno: sem preventDefault ele sobe como erro global da página (telemetria).
      event.preventDefault();
      if (settled) return;
      settled = true;
      cleanup();
      terminateWorkerInstance(worker, isShared);
      const errEvent = event as ErrorEvent;
      const message =
        errEvent.message ||
        (executionStarted
          ? "Erro no Web Worker do Pyodide."
          : PYODIDE_BOOTSTRAP_ERROR_MESSAGE);
      options?.onProgress?.({ stage: "error", percent: 0, label: message });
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

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    armWatchdog(bootstrapTimeoutMs, "bootstrap");

    worker.postMessage({
      type: "run",
      runId,
      userCode,
      cdnBase: options?.cdnBase ?? resolvePyodideBase(),
      testCases: testCases.map((tc) => ({
        id: tc.id,
        label: tc.label,
        expression: tc.expression,
        expected: tc.expected,
      })),
    });
  });
}

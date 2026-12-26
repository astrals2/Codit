import { CONSOLE_FORMAT_SOURCE } from "@/modules/sandbox/console-format";
import {
  ERROR_LOCATION_SOURCE,
  LINE_PROBE_SCRIPT,
} from "@/modules/sandbox/error-location";
import { GUEST_CONSOLE_SOURCE } from "@/modules/sandbox/guest/console";
import { GUEST_DIALOGS_SOURCE } from "@/modules/sandbox/guest/dialogs";
import { GUEST_PAGE_SOURCE } from "@/modules/sandbox/guest/page";
import { LOOP_TICK_NAME, LOOP_TICK_SOURCE } from "@/modules/sandbox/loop-guard";

export const SANDBOX_MESSAGE_SOURCE = "codit-sandbox";
export const SANDBOX_MAX_CONSOLE_MESSAGES = 500;
export const SANDBOX_MAX_CONSOLE_TEXT_LENGTH = 4000;
export const SANDBOX_MAX_OUTPUT_CHARS = 32 * 1024;
/** Abaixo do limite de 4 s do Estúdio, para o aluno ver qual laço travou. */
export const SANDBOX_LOOP_LIMIT_MS = 2500;

const REPLAY_TOKEN = '"__CODIT_REPLAY__"';
const MAX_REPLAY_ANSWERS = 200;
const MAX_REPLAY_CHARS = 64 * 1024;

/** Janela que o código abriu durante o carregamento e o que a pessoa respondeu. */
export interface SandboxAnswer {
  kind: "alert" | "confirm" | "prompt";
  message: string;
  value: string | boolean | null;
}

/** O que passa de uma execução para a próxima: respostas, sorteio e `localStorage`. */
export interface SandboxReplay {
  /** `null` pede um sorteio novo. */
  seed: number | null;
  answers: SandboxAnswer[];
  storage: Record<string, string>;
}

/** Script que precisa vir antes de qualquer código do aluno no documento isolado. */
export function buildSandboxGuestScript(runId: string): string {
  const config = {
    runId,
    maxMessages: SANDBOX_MAX_CONSOLE_MESSAGES,
    maxText: SANDBOX_MAX_CONSOLE_TEXT_LENGTH,
    maxChars: SANDBOX_MAX_OUTPUT_CHARS,
    loopLimitMs: SANDBOX_LOOP_LIMIT_MS,
  };

  // O segundo script descobre se o navegador conta as linhas a partir do próprio
  // <script> (linha 4 aqui) ou do documento; só no primeiro caso a linha é exibida.
  return `<script>
(function () {
  var CONFIG = ${JSON.stringify(config)};
  var REPLAY = ${REPLAY_TOKEN};
  if (typeof REPLAY === "string") REPLAY = { seed: null, answers: [], storage: {} };
  if (REPLAY.seed === null) REPLAY.seed = Math.floor(Math.random() * 4294967296);
  var STOP = { toString: function () { return "Aguardando a resposta."; } };
  var stopping = false;
  var nativeSetTimeout = window.setTimeout.bind(window);
  var channel = new MessageChannel();
  var afterTaskQueue = [];

  channel.port1.onmessage = function () {
    var queue = afterTaskQueue;
    afterTaskQueue = [];
    queue.forEach(function (run) { run(); });
  };
  function afterTask(run) {
    afterTaskQueue.push(run);
    if (afterTaskQueue.length === 1) channel.port2.postMessage(0);
  }
  function send(payload) {
    payload.source = ${JSON.stringify(SANDBOX_MESSAGE_SOURCE)};
    payload.runId = CONFIG.runId;
    if (window.parent !== window) window.parent.postMessage(payload, "*");
  }

  // A interrupção de prompt()/confirm() não é erro do aluno.
  window.addEventListener("error", function (event) {
    if (event.error !== STOP && !(stopping && event.target === window)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.addEventListener("unhandledrejection", function (event) {
    if (event.reason !== STOP) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  });

  // Sorteio com semente: ao rodar de novo com a resposta, os números se repetem.
  var state = REPLAY.seed >>> 0;
  Math.random = function () {
    state = (state + 0x6d2b79f5) >>> 0;
    var t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

${LOOP_TICK_SOURCE}
  window.${LOOP_TICK_NAME} = __coditCreateTick(CONFIG.loopLimitMs, afterTask, function () {
    if (stopping) throw STOP;
  });
${CONSOLE_FORMAT_SOURCE}${ERROR_LOCATION_SOURCE}
${GUEST_CONSOLE_SOURCE}
${GUEST_DIALOGS_SOURCE}
${GUEST_PAGE_SOURCE}
  function sendReady() { send({ type: "ready" }); }
  document.addEventListener("DOMContentLoaded", sendReady);
  window.addEventListener("load", sendReady);
  afterTask(sendReady);
})();
</script>
${LINE_PROBE_SCRIPT}`;
}

/** Documento com as respostas, a semente e o `localStorage` da execução anterior. */
export function withSandboxReplay(
  html: string,
  replay: SandboxReplay | null,
): string {
  if (!replay) return html;
  const json = JSON.stringify(replay).replace(/</g, "\\u003c");
  return html.replace(REPLAY_TOKEN, () => json);
}

export interface SandboxLogEntry {
  level: "log" | "info" | "warn" | "error";
  text: string;
}

/** Linhas de console vindas da prévia; o que não tiver o formato esperado é ignorado. */
export function parseSandboxLogs(entries: unknown): SandboxLogEntry[] {
  if (!Array.isArray(entries)) return [];
  return entries
    .slice(0, SANDBOX_MAX_CONSOLE_MESSAGES + 1)
    .flatMap((entry: unknown) => {
      if (!entry || typeof entry !== "object") return [];
      const { level, text } = entry as Record<string, unknown>;
      if (typeof text !== "string") return [];
      const known =
        level === "info" || level === "warn" || level === "error"
          ? level
          : "log";
      return [
        {
          level: known,
          text: text.slice(0, SANDBOX_MAX_CONSOLE_TEXT_LENGTH + 1),
        },
      ];
    });
}

function isAnswer(value: unknown): value is SandboxAnswer {
  if (!value || typeof value !== "object") return false;
  const { kind, message, value: given } = value as Record<string, unknown>;
  return (
    (kind === "alert" || kind === "confirm" || kind === "prompt") &&
    typeof message === "string" &&
    (given === null || typeof given === "string" || typeof given === "boolean")
  );
}

/** Lê o aviso da prévia. Vem do código do aluno: qualquer coisa fora do formato é ignorada. */
export function parseSandboxReplayMessage(
  data: unknown,
): { restart: boolean; replay: SandboxReplay } | null {
  if (!data || typeof data !== "object") return null;
  const message = data as Record<string, unknown>;
  if (message.source !== SANDBOX_MESSAGE_SOURCE || message.type !== "replay")
    return null;
  const { seed, answers, storage } = message;
  if (typeof seed !== "number" || !Number.isFinite(seed)) return null;
  if (
    !Array.isArray(answers) ||
    answers.length > MAX_REPLAY_ANSWERS ||
    !answers.every(isAnswer)
  ) {
    return null;
  }
  if (!storage || typeof storage !== "object") return null;
  const entries = Object.entries(storage).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  const replay: SandboxReplay = {
    seed,
    answers,
    storage: Object.fromEntries(entries),
  };
  if (JSON.stringify(replay).length > MAX_REPLAY_CHARS) return null;
  return { restart: message.restart === true, replay };
}

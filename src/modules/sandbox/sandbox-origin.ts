import { isTauriRuntime } from "@/lib/desktop-window-icon";
import { isCapacitorNative } from "@/lib/native-oauth";
import { CODIT_PUBLIC_WEB_ORIGIN } from "@/modules/social/public-project-link";

/**
 * Página isolada para o código dos alunos (SEC-02).
 *
 * `srcdoc` herda a CSP do app e por isso exigiria `'unsafe-inline'`. No lugar
 * dele, o iframe abre `public/sandbox-host.html`, que tem CSP própria, e recebe
 * o documento por `postMessage`. O iframe é sempre `sandbox="allow-scripts"`
 * (origem opaca), então servir a página pelo mesmo domínio não dá ao código
 * acesso ao app. A página avisa quando está pronta; sem o aviso, vale o próximo
 * endereço da lista.
 */

/** Sem `.html`: a Vercel publica o export assim. Igual a csp.config.mjs. */
export const SANDBOX_HOST_PATH = "/sandbox-host";
export const SANDBOX_DOCUMENT_MESSAGE = "__coditSandboxDocument";
export const SANDBOX_HOST_MESSAGE = "__coditSandboxHost";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
/** Folga para o aviso chegar depois do `load`, que também dispara em página de erro. */
const LOAD_GRACE_MS = 300;
/** Abaixo do limite de 4 s das lições, para sobrar tempo de rodar embutido. */
const HOST_TIMEOUT_MS = 1500;
const HOST_RETRY_MS = 5 * 60_000;

export interface SandboxHosts {
  /** Endereços da página isolada, em ordem de preferência. */
  urls: string[];
  /** `srcdoc` como último recurso: só onde a CSP do app permite scripts inline. */
  inlineFallback: boolean;
}

function isNativeApp(): boolean {
  return isTauriRuntime() || isCapacitorNative();
}

/** Domínio separado opcional. Mesma validação de csp.config.mjs. */
export function parseSandboxOrigin(raw: string | undefined): string | null {
  try {
    const url = new URL((raw ?? "").trim());
    const isLocalHttp = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
    return url.protocol === "https:" || isLocalHttp ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Sem `NEXT_PUBLIC_SANDBOX_ORIGIN`, a web usa a página do próprio site e os apps
 * nativos usam a do site publicado, com `srcdoc` quando estão sem internet. Uma
 * URL na variável entra na frente; `"off"` usa só `srcdoc`.
 */
export function resolveSandboxHosts(
  raw: string | undefined = process.env.NEXT_PUBLIC_SANDBOX_ORIGIN,
  native: boolean = isNativeApp(),
): SandboxHosts {
  if (raw?.trim() === "off") return { urls: [], inlineFallback: true };
  const separate = parseSandboxOrigin(raw);
  return {
    urls: [
      ...(separate ? [`${separate}/`] : []),
      native ? `${CODIT_PUBLIC_WEB_ORIGIN}${SANDBOX_HOST_PATH}` : SANDBOX_HOST_PATH,
    ],
    inlineFallback: native,
  };
}

const unavailableUntil = new Map<string, number>();

/**
 * Coloca `html` dentro do iframe isolado e chama `onDelivered` quando ele chega
 * lá. Devolve uma função que cancela a entrega pendente (por exemplo, quando o
 * componente desmonta).
 */
export function loadSandboxDocument(
  iframe: HTMLIFrameElement,
  html: string,
  { urls, inlineFallback }: SandboxHosts = resolveSandboxHosts(),
  onDelivered?: () => void,
): () => void {
  const queue = urls.filter(
    (url, index) =>
      (!inlineFallback && index === urls.length - 1) ||
      (unavailableUntil.get(url) ?? 0) <= Date.now(),
  );
  let current: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hasAlternative = () => queue.length > 0 || inlineFallback;

  function stop() {
    clearTimeout(timer);
    window.removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
  }

  function tryNext() {
    clearTimeout(timer);
    if (current) unavailableUntil.set(current, Date.now() + HOST_RETRY_MS);
    current = queue.shift();
    if (!current) {
      stop();
      iframe.removeAttribute("src");
      iframe.srcdoc = html;
      onDelivered?.();
      return;
    }
    iframe.removeAttribute("srcdoc");
    iframe.src = current;
    if (hasAlternative()) timer = setTimeout(tryNext, HOST_TIMEOUT_MS);
  }

  function onMessage(event: MessageEvent) {
    const target = iframe.contentWindow;
    if (!target || event.source !== target) return;
    if ((event.data as Record<string, unknown> | null)?.[SANDBOX_HOST_MESSAGE] !== "ready") return;
    stop();
    // O iframe tem origem opaca: `targetOrigin` precisa ser "*".
    target.postMessage({ [SANDBOX_DOCUMENT_MESSAGE]: html }, "*");
    onDelivered?.();
  }

  function onLoad() {
    if (!hasAlternative()) return;
    clearTimeout(timer);
    timer = setTimeout(tryNext, LOAD_GRACE_MS);
  }

  window.addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  tryNext();
  return stop;
}

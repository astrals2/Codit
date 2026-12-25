// Fonte única da Content-Security-Policy do Codit (PLAT-01).
//
// Gera a CSP dos 5 pontos que antes eram copiados à mão:
//   - next.config.ts (dev e build servidor) importa daqui;
//   - vercel.json, src-tauri/tauri.conf.json e MainActivity.java são escritos
//     por `npm run csp:sync` (scripts/sync-csp.mjs);
//   - scripts/serve-static-out.mjs lê o vercel.json gerado.
// O teste tests/unit/csp-sync.test.ts falha se algum arquivo divergir.
//
// Para mudar a CSP: edite este arquivo e rode `npm run csp:sync`.

export const SUPABASE_ORIGIN = "https://yirtthdqdttxufoxvvml.supabase.co";
export const SUPABASE_WS_ORIGIN = "wss://yirtthdqdttxufoxvvml.supabase.co";
export const PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v0.27.4/full/";
const GITHUB_UPDATER_ORIGINS = [
  "https://github.com",
  "https://release-assets.githubusercontent.com",
  "https://objects.githubusercontent.com",
];
const REMOTE_IMAGES = [
  SUPABASE_ORIGIN,
  "https://*.googleusercontent.com",
  "https://*.giphy.com",
  "https://media.tenor.com",
  "https://c.tenor.com",
  "https://avatars.githubusercontent.com",
];
const TAURI_ASSET = ["asset:", "http://asset.localhost", "https://asset.localhost"];
const TAURI_IPC = ["ipc:", "http://ipc.localhost", "https://ipc.localhost"];
const TAURI_DEV_SERVER = "http://localhost:3000";

/**
 * Site publicado: Android e desktop abrem a página isolada servida por ele.
 * Igual a CODIT_PUBLIC_WEB_ORIGIN (src/modules/social/public-project-link.ts).
 */
export const PUBLIC_WEB_ORIGIN = "https://codit-omega.vercel.app";

/** Página isolada (public/sandbox-host.html) que roda o código dos alunos (SEC-02). */
export const SANDBOX_HOST_PATH = "/sandbox-host";

const NATIVE_APP_ORIGINS = [
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
  "https://localhost",
];

/**
 * CSP só da página isolada. `sandbox allow-scripts` mantém a origem opaca mesmo
 * se alguém abrir o endereço direto; o resto é aberto para os projetos dos
 * alunos poderem usar bibliotecas, imagens e APIs da internet.
 */
export const SANDBOX_HOST_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https:",
  "style-src 'unsafe-inline' https:",
  "img-src data: blob: https:",
  "font-src data: https:",
  "media-src data: blob: https:",
  "worker-src blob:",
  "connect-src https:",
  `frame-ancestors 'self' ${NATIVE_APP_ORIGINS.join(" ")}`,
].join("; ");

/**
 * Origens que o app pode abrir em iframe. NEXT_PUBLIC_SANDBOX_ORIGIN acrescenta
 * um domínio separado; "off" volta ao <iframe srcdoc>, que não usa frame-src.
 * Mesma regra de resolveSandboxHosts em src/modules/sandbox/sandbox-origin.ts.
 * @param {CspTarget} target
 * @param {string | undefined} [raw]
 * @returns {string[]}
 */
export function resolveSandboxFrameSources(target, raw = process.env.NEXT_PUBLIC_SANDBOX_ORIGIN) {
  const value = (raw ?? "").trim();
  if (value === "off") return [];
  const sources = ["'self'"];
  try {
    const url = new URL(value);
    const isLocalHttp = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol === "https:" || isLocalHttp) sources.push(url.origin);
  } catch {
    // Sem domínio separado.
  }
  if (target !== "web") sources.push(PUBLIC_WEB_ORIGIN);
  return sources;
}

/**
 * @typedef {"web" | "tauri" | "android"} CspTarget
 * @param {{ target: CspTarget; dev?: boolean; frameSources?: string[]; pyodideCdn?: boolean }} options
 * @returns {string}
 */
export function buildCsp({
  target,
  dev = false,
  frameSources = resolveSandboxFrameSources(target),
  pyodideCdn = target !== "web",
}) {
  const isTauri = target === "tauri";
  const isWeb = target === "web";
  // A Vercel serve o Pyodide do próprio domínio (scripts/copy-pyodide.mjs);
  // desktop, Android e o `next dev` baixam do CDN.
  const pyodide = pyodideCdn ? [PYODIDE_CDN] : [];
  const tauriDev = isTauri && dev ? [TAURI_DEV_SERVER] : [];

  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(dev ? ["'unsafe-eval'"] : []),
    "'wasm-unsafe-eval'",
    "blob:",
    ...pyodide,
    ...tauriDev,
  ];
  const connectSrc = [
    "'self'",
    ...(isTauri ? TAURI_IPC : []),
    ...(isTauri && dev ? [TAURI_DEV_SERVER, "ws://localhost:3000"] : []),
    SUPABASE_ORIGIN,
    SUPABASE_WS_ORIGIN,
    ...pyodide,
    ...(isWeb ? [] : isTauri && dev ? GITHUB_UPDATER_ORIGINS : ["https://api.github.com", ...GITHUB_UPDATER_ORIGINS]),
    ...(isWeb && dev ? ["ws:", "wss:"] : []),
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "worker-src 'self' blob:",
    `style-src 'self' 'unsafe-inline'${isTauri && dev ? ` ${TAURI_DEV_SERVER}` : ""}`,
    `img-src ${["'self'", "data:", "blob:", ...(isTauri ? TAURI_ASSET : []), ...tauriDev, ...REMOTE_IMAGES].join(" ")}`,
    `font-src 'self' data:${isTauri && dev ? ` ${TAURI_DEV_SERVER}` : ""}`,
    `media-src 'self' blob: ${SUPABASE_ORIGIN}`,
    `connect-src ${connectSrc.join(" ")}`,
    ...(frameSources.length ? [`frame-src ${frameSources.join(" ")}`] : []),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // frame-ancestors não vale no WebView do Android (sem cabeçalho de página).
    ...(target === "android" ? [] : ["frame-ancestors 'none'"]),
    ...(isWeb && !dev ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}

/** CSP do service worker (`/sw.js`). */
export const SERVICE_WORKER_CSP = "default-src 'self'; script-src 'self'";

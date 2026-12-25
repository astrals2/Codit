// Escreve a CSP de csp.config.mjs em vercel.json, src-tauri/tauri.conf.json e
// MainActivity.java (PLAT-01). Uso: `npm run csp:sync` (ou `--check` no CI).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  buildCsp,
  resolveSandboxFrameSources,
  SANDBOX_HOST_CSP,
  SANDBOX_HOST_PATH,
  SERVICE_WORKER_CSP,
} from "../csp.config.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CSP_FILES = {
  vercel: join(root, "vercel.json"),
  tauri: join(root, "src-tauri", "tauri.conf.json"),
  android: join(root, "android", "app", "src", "main", "java", "com", "codit", "app", "MainActivity.java"),
};

export function expectedCsps(env = process.env) {
  /** @param {import("../csp.config.mjs").CspTarget} target */
  const frames = (target) => resolveSandboxFrameSources(target, env.NEXT_PUBLIC_SANDBOX_ORIGIN ?? "");
  return {
    web: buildCsp({ target: "web", frameSources: frames("web") }),
    tauri: buildCsp({ target: "tauri", frameSources: frames("tauri") }),
    tauriDev: buildCsp({ target: "tauri", dev: true, frameSources: frames("tauri") }),
    android: buildCsp({ target: "android", frameSources: frames("android") }),
    serviceWorker: SERVICE_WORKER_CSP,
    sandboxHost: SANDBOX_HOST_CSP,
  };
}

function setHeader(rule, key, value) {
  const header = rule.headers.find((item) => item.key === key);
  if (!header) throw new Error(`vercel.json: cabeçalho ${key} ausente em ${rule.source}`);
  header.value = value;
}

export function renderVercel(raw, csps) {
  const config = JSON.parse(raw);
  for (const rule of config.headers) {
    if (rule.source === "/(.*)") setHeader(rule, "Content-Security-Policy", csps.web);
    if (rule.source === "/sw.js") setHeader(rule, "Content-Security-Policy", csps.serviceWorker);
    if (rule.source === SANDBOX_HOST_PATH) setHeader(rule, "Content-Security-Policy", csps.sandboxHost);
  }
  return `${JSON.stringify(config, null, 2)}\n`;
}

export function renderTauri(raw, csps) {
  const config = JSON.parse(raw);
  config.app.security.csp = csps.tauri;
  // O desktop segue sem hashes de script: o modo estrito (CODIT_STRICT_CSP)
  // só foi validado na web. O sandbox já roda fora da origem nos dois casos.
  config.app.security.dangerousDisableAssetCspModification = ["script-src", "style-src"];
  config.app.security.devCsp = csps.tauriDev;
  return `${JSON.stringify(config, null, 2)}\n`;
}

export function renderAndroid(raw, csps) {
  const pattern = /(private static final String ANDROID_WEBVIEW_CSP =\n)([\s\S]*?;)(\n)/;
  if (!pattern.test(raw)) throw new Error("MainActivity.java: ANDROID_WEBVIEW_CSP não encontrado");
  const parts = csps.android.split("; ");
  const body = parts
    .map((part, index) => {
      const suffix = index === parts.length - 1 ? `"${part}";` : `"${part}; " +`;
      return `        ${suffix}`;
    })
    .join("\n");
  return raw.replace(pattern, `$1${body}$3`);
}

function main() {
  const check = process.argv.includes("--check");
  const csps = expectedCsps();
  const renderers = { vercel: renderVercel, tauri: renderTauri, android: renderAndroid };
  const stale = [];
  for (const [name, file] of Object.entries(CSP_FILES)) {
    const raw = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const next = renderers[name](raw, csps);
    // A Vercel minifica o vercel.json antes do build: JSON se compara pelo
    // conteúdo, não pela formatação.
    const current = file.endsWith(".json") ? `${JSON.stringify(JSON.parse(raw), null, 2)}\n` : raw;
    if (next !== current) {
      stale.push(name);
      if (!check) writeFileSync(file, next);
    }
  }
  if (check && stale.length > 0) {
    console.error(`[csp:sync] CSP divergente em: ${stale.join(", ")}. Rode npm run csp:sync.`);
    process.exit(1);
  }
  console.log(stale.length ? `[csp:sync] atualizado: ${stale.join(", ")}` : "[csp:sync] tudo sincronizado");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}

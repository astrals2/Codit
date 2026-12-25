// CSP estrita para o build web (SEC-02). Roda no `postbuild` só com
// CODIT_STRICT_CSP=1 e sem NEXT_PUBLIC_SANDBOX_ORIGIN=off (o código dos alunos
// precisa rodar na página isolada, senão o `srcdoc` quebra).
//
// O export estático do Next tem scripts inline diferentes em cada página, então
// não dá para listar hashes num cabeçalho único. Cada HTML recebe uma
// <meta http-equiv="Content-Security-Policy"> com os hashes dos seus scripts.
// O navegador aplica as duas políticas (cabeçalho + meta); como a meta não tem
// 'unsafe-inline', só os scripts com hash rodam.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveSandboxFrameSources, SANDBOX_HOST_PATH } from "../csp.config.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

export function shouldApplyStrictCsp(env = process.env) {
  return (
    env.CODIT_STRICT_CSP === "1" &&
    resolveSandboxFrameSources("web", env.NEXT_PUBLIC_SANDBOX_ORIGIN ?? "").length > 0
  );
}

export function inlineScriptHashes(html) {
  const hashes = new Set();
  for (const match of html.matchAll(INLINE_SCRIPT)) {
    const body = match[1] ?? "";
    if (!body.trim()) continue;
    hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
  }
  return [...hashes];
}

export function injectStrictCspMeta(html, extraScriptSources = []) {
  if (html.includes('data-codit-strict-csp')) return html;
  const hashes = inlineScriptHashes(html);
  const policy = ["'self'", "'wasm-unsafe-eval'", "blob:", ...extraScriptSources, ...hashes].join(" ");
  const meta = `<meta http-equiv="Content-Security-Policy" data-codit-strict-csp content="script-src ${policy}">`;
  return html.replace(/<head([^>]*)>/i, `<head$1>${meta}`);
}

function listHtmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "pyodide" ? [] : listHtmlFiles(full);
    return name.endsWith(".html") ? [full] : [];
  });
}

/** @param {string} outDir */
export function listStrictCspFiles(outDir) {
  // A página isolada tem CSP própria (vercel.json) e roda o código do aluno.
  const sandboxHost = join(outDir, `${SANDBOX_HOST_PATH}.html`);
  return listHtmlFiles(outDir).filter((file) => file !== sandboxHost);
}

function main() {
  if (!shouldApplyStrictCsp()) {
    console.log("[csp-hash-inline] CSP estrita desligada (CODIT_STRICT_CSP).");
    return;
  }
  const outDir = join(root, "out");
  const files = listStrictCspFiles(outDir);
  for (const file of files) {
    writeFileSync(file, injectStrictCspMeta(readFileSync(file, "utf8")));
  }
  console.log(`[csp-hash-inline] CSP estrita aplicada em ${files.length} páginas.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}

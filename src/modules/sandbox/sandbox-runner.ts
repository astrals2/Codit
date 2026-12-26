import type { SandboxLanguage } from "@/lib/supabase/database.types";
import { buildSandboxGuestScript } from "@/modules/sandbox/guest";
import { getLanguageMeta } from "@/modules/sandbox/language-catalog";
import { guardLoops } from "@/modules/sandbox/loop-guard";

export const SANDBOX_EXECUTION_TIMEOUT_MS = 4000;

export function escapeClosingTag(source: string, tagName: string): string {
  const pattern = new RegExp(`</(${tagName})`, "gi");
  return source.replace(pattern, "<\\/$1");
}

/** Código pronto para um `<script>`: laços com freio e o nome do arquivo nos erros. */
export function prepareScript(code: string, fileName: string): string {
  return `${guardLoops(code)}\n//# sourceURL=${encodeURIComponent(fileName)}\n`;
}

const INLINE_SCRIPT_PATTERN = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

/** Prepara cada `<script>` embutido no HTML do projeto (os de fora ficam como estão). */
export function prepareInlineScripts(html: string): string {
  return html.replace(INLINE_SCRIPT_PATTERN, (full, attributes: string, code: string) => {
    const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1] ?? "";
    const isJavaScript = /^$|^module$|(?:java|ecma)script$/i.test(type);
    if (!isJavaScript || /\bsrc\s*=/i.test(attributes) || !code.trim()) return full;
    const fileName = /\bdata-codit-file=["']([^"']+)["']/i.exec(attributes)?.[1] ?? "<script>";
    // A quebra depois de <script> conta como linha 1 e deslocaria os erros.
    return `<script${attributes}>${prepareScript(code.replace(/^\r?\n/, ""), fileName)}</script>`;
  });
}

export const SANDBOX_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: https: blob:; font-src data: https:;" />';

function injectHeadPayload(html: string, headPayload: string): string {
  const withoutDoctype = html.trimStart().replace(/^<!doctype[^>]*>\s*/i, "");

  if (/<(?:html|head|body)\b/i.test(withoutDoctype)) {
    return `<!doctype html>\n${headPayload}\n${withoutDoctype}`;
  }

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    ${headPayload}
    <style>
      body {
        margin: 0;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
    </style>
  </head>
  <body>
    ${html}
  </body>
</html>`;
}

function isCompiledHtmlDocument(sourceCode: string): boolean {
  return /^\s*(?:<!doctype\s+html\b|<html[\s>])/i.test(sourceCode);
}

export function buildSandboxedPreviewDocument(
  language: SandboxLanguage,
  sourceCode: string,
  runId: string,
): string {
  const headPayload = `${SANDBOX_CSP_META}\n${buildSandboxGuestScript(runId)}`;

  if (language === "css") {
    if (isCompiledHtmlDocument(sourceCode)) {
      return injectHeadPayload(prepareInlineScripts(sourceCode), headPayload);
    }
    const safeCss = sourceCode.replace(/<\/(style)/gi, "\\3c/$1");
    return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    ${headPayload}
    <style>${safeCss}</style>
  </head>
  <body style="margin:0;">
    <div class="codit-showcase">
      <article class="codit-card">
        <span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.8;">Vitrine CSS3 · Codit</span>
        <h1 style="margin:8px 0 6px;">Pré-visualização de Estilo</h1>
        <p style="margin:0;line-height:1.5;opacity:0.9;">
          Use as classes <code>.codit-showcase</code>, <code>.codit-card</code> e <code>.codit-btn</code> ou seletores HTML padrão.
        </p>
        <button type="button" class="codit-btn" onclick="console.log('Botão CSS clicado!')">
          Botão de Exemplo
        </button>
      </article>
    </div>
  </body>
</html>`;
  }

  if (language === "javascript" || language === "typescript") {
    if (language === "javascript" && isCompiledHtmlDocument(sourceCode)) {
      return injectHeadPayload(prepareInlineScripts(sourceCode), headPayload);
    }
    const script = escapeClosingTag(
      prepareScript(sourceCode, getLanguageMeta(language).fileName),
      "script",
    );
    const isTs = language === "typescript";
    const badgeLabel = isTs ? "TS" : "JS";
    const badgeStyle = isTs
      ? "background: rgba(49, 120, 198, 0.22); color: #93c5fd;"
      : "background: rgba(247, 223, 30, 0.16); color: #fde047;";
    return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    ${headPayload}
    <style>
      body {
        margin: 0;
        padding: 18px;
        min-height: 100vh;
        box-sizing: border-box;
        background: #0b0a16;
        color: #f4f2ff;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .banner {
        border: 1px solid #2c2752;
        background: #141228;
        border-radius: 12px;
        padding: 12px 14px;
        font-size: 12px;
        margin-bottom: 12px;
      }
      .badge {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        ${badgeStyle}
        font-weight: 700;
        margin-right: 8px;
      }
      #codit-js-lines {
        margin: 0;
        padding: 12px 14px;
        border-radius: 12px;
        background: #111022;
        border: 1px solid #231f42;
        font-size: 12px;
        line-height: 1.6;
        white-space: pre-wrap;
        word-break: break-word;
      }
      #codit-js-lines:empty::before {
        content: "Nada impresso ainda. Use console.log(...) para ver valores aqui.";
        opacity: 0.75;
      }
    </style>
  </head>
  <body>
    <div class="banner">
      <span class="badge">${badgeLabel}</span>
      <span>Saída em tempo real no Sandbox Isolado Codit</span>
    </div>
    <pre id="codit-js-lines"></pre>
    <script>${script}</script>
  </body>
</html>`;
  }

  return injectHeadPayload(prepareInlineScripts(sourceCode), headPayload);
}

export function buildSandboxErrorDocument(
  heading: string,
  errorMessage: string,
  runId: string,
): string {
  const safeMsg = errorMessage
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const serializedErr = JSON.stringify(errorMessage).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    ${SANDBOX_CSP_META}
    ${buildSandboxGuestScript(runId)}
    <style>
      body {
        margin: 0;
        padding: 18px;
        min-height: 100vh;
        box-sizing: border-box;
        background: #0b0a16;
        color: #fca5a5;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
      }
      .err-box {
        border: 1px solid rgba(248, 113, 113, 0.4);
        background: rgba(248, 113, 113, 0.08);
        border-radius: 10px;
        padding: 12px 14px;
        white-space: pre-wrap;
        word-break: break-word;
      }
    </style>
  </head>
  <body>
    <div class="err-box">${heading}: ${safeMsg}</div>
    <script>console.error(${serializedErr});</script>
  </body>
</html>`;
}

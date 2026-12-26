import { describe, expect, it } from "vitest";
import {
  buildSandboxedPreviewDocument,
  prepareInlineScripts,
} from "@/modules/sandbox/sandbox-runner";

describe("sandbox-runner", () => {
  it("injects restrictive CSP and console bridge into HTML/CSS/JS documents", () => {
    const doc = buildSandboxedPreviewDocument(
      "html_css_js",
      "<h1>Olá Codit</h1><script>console.log('ok')</script>",
      "run-42",
    );

    expect(doc).toContain('http-equiv="Content-Security-Policy"');
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain('"codit-sandbox"');
    expect(doc).toContain('"run-42"');
    expect(doc).toContain("<h1>Olá Codit</h1>");
  });

  it("wraps CSS3 code inside the showcase preview and escapes closing style tags", () => {
    const doc = buildSandboxedPreviewDocument(
      "css",
      ".codit-card { color: red; }</style><script>alert(1)</script>",
      "run-css",
    );

    expect(doc).toContain('class="codit-showcase"');
    expect(doc).toContain('class="codit-card"');
    expect(doc).toContain("\\3c/style>");
  });

  it("wraps JavaScript code inside console mirror and escapes closing script tags", () => {
    const doc = buildSandboxedPreviewDocument(
      "javascript",
      "const msg = '</script>'; console.log(msg);",
      "run-js",
    );

    expect(doc).toContain('id="codit-js-lines"');
    expect(doc).toContain("<\\/script>");
    expect(doc).toContain('"run-js"');
  });

  it("renders compiled multi-file HTML documents instead of wrapping HTML inside <script> or <style>", () => {
    const compiledHtml =
      '<!doctype html><html lang="pt-BR"><head></head><body><h1>Oi</h1><script>console.log("alo");</script></body></html>';

    const jsDoc = buildSandboxedPreviewDocument("javascript", compiledHtml, "run-js-html");
    expect(jsDoc).not.toContain('id="codit-js-lines"');
    expect(jsDoc).toContain('console.log("alo");');
    expect(jsDoc).toContain('"run-js-html"');

    const cssDoc = buildSandboxedPreviewDocument("css", compiledHtml, "run-css-html");
    expect(cssDoc).not.toContain('class="codit-showcase"');
    expect(cssDoc).toContain("<h1>Oi</h1>");
  });

  it("protects loops and names the file of each inline script, keeping its line numbers", () => {
    const html =
      '<script data-codit-file="js/app.js">\nlet i = 0;\nwhile (true) i++;\n</script><script>for (;;) {}</script>';
    const prepared = prepareInlineScripts(html);

    // Sem a quebra depois de <script>, a linha 1 do bloco é a linha 1 do arquivo.
    expect(prepared).toContain(
      '<script data-codit-file="js/app.js">let i = 0;\nwhile (true) {__coditTick(2);i++;}',
    );
    expect(prepared).toContain("//# sourceURL=js%2Fapp.js");
    expect(prepared).toContain("for (;;) {__coditTick(1);}");
    expect(prepared).toContain("//# sourceURL=%3Cscript%3E");
  });

  it("leaves external scripts and data blocks untouched", () => {
    const html =
      '<script src="app.js"></script><script type="application/json">{"while":1}</script><script type="text/template">for (;;) {}</script>';
    expect(prepareInlineScripts(html)).toBe(html);
  });
});

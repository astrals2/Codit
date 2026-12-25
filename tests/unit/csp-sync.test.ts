import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_WEB_ORIGIN,
  PYODIDE_CDN,
  resolveSandboxFrameSources,
  SANDBOX_HOST_CSP,
  SANDBOX_HOST_PATH,
} from "../../csp.config.mjs";
import { resolveSandboxHosts } from "@/modules/sandbox/sandbox-origin";
import { CSP_FILES, expectedCsps, renderAndroid, renderTauri, renderVercel } from "../../scripts/sync-csp.mjs";

const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

describe("CSP fonte única (PLAT-01)", () => {
  const csps = expectedCsps({} as unknown as NodeJS.ProcessEnv);

  it("vercel.json, tauri.conf.json e MainActivity.java batem com csp.config.mjs", () => {
    const files = CSP_FILES as Record<"vercel" | "tauri" | "android", string>;
    expect(renderVercel(read(files.vercel), csps)).toBe(read(files.vercel));
    expect(renderTauri(read(files.tauri), csps)).toBe(read(files.tauri));
    expect(renderAndroid(read(files.android), csps)).toBe(read(files.android));
  });

  it("web (Vercel) não depende do CDN do Pyodide; desktop e Android sim", () => {
    expect(csps.web).not.toContain(PYODIDE_CDN);
    expect(csps.tauri).toContain(PYODIDE_CDN);
    expect(csps.android).toContain(PYODIDE_CDN);
  });

  it("a web abre só a própria página isolada; os apps nativos também a do site", () => {
    expect(csps.web).toContain("frame-src 'self';");
    expect(csps.android).toContain(`frame-src 'self' ${PUBLIC_WEB_ORIGIN};`);
    expect(csps.tauri).toContain(`frame-src 'self' ${PUBLIC_WEB_ORIGIN};`);
    const env = (value: string) =>
      expectedCsps({ NEXT_PUBLIC_SANDBOX_ORIGIN: value } as unknown as NodeJS.ProcessEnv);
    expect(env("off").web).not.toContain("frame-src");
    expect(env("https://sandbox.codit.test").web).toContain("frame-src 'self' https://sandbox.codit.test;");
  });

  it("todo endereço que o cliente abre está liberado na CSP", () => {
    for (const raw of ["", "off", "https://sandbox.codit.test/x", "http://127.0.0.1:4000", "http://evil.test"]) {
      for (const target of ["web", "tauri", "android"] as const) {
        const { urls } = resolveSandboxHosts(raw, target !== "web");
        const sources = resolveSandboxFrameSources(target, raw);
        const needed = urls.map((url) => (url.startsWith("/") ? "'self'" : new URL(url).origin));
        expect(sources).toEqual(expect.arrayContaining(needed));
        expect(sources).not.toContain("http://evil.test");
      }
    }
  });

  it("a página isolada tem CSP própria: origem opaca e só o Codit pode abri-la", () => {
    const vercel = JSON.parse(read((CSP_FILES as Record<"vercel" | "tauri" | "android", string>).vercel)) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const sources = vercel.headers.map((rule) => rule.source);
    expect(sources.indexOf(SANDBOX_HOST_PATH)).toBeGreaterThan(sources.indexOf("/(.*)"));
    const rule = vercel.headers.find((item) => item.source === SANDBOX_HOST_PATH);
    const csp = rule?.headers.find((item) => item.key === "Content-Security-Policy")?.value;
    expect(csp).toBe(SANDBOX_HOST_CSP);
    expect(csp).toMatch(/^sandbox allow-scripts;/);
    expect(csp).toContain("frame-ancestors 'self' tauri://localhost http://tauri.localhost");
    expect(csp).not.toContain("allow-same-origin");
  });

  it("o Tauri mantém script-src sem hashes (desktop não testado no modo estrito)", () => {
    const tauri = JSON.parse(read((CSP_FILES as Record<"vercel" | "tauri" | "android", string>).tauri));
    expect(tauri.app.security.dangerousDisableAssetCspModification).toEqual(["script-src", "style-src"]);
  });

  it("next.config.ts usa a mesma fonte", () => {
    const nextConfig = read(path.resolve(__dirname, "../../next.config.ts"));
    expect(nextConfig).toContain('from "./csp.config.mjs"');
  });
});

describe("CSP estrita com hashes (SEC-02)", () => {
  it("só liga com CODIT_STRICT_CSP=1 e página isolada em uso", async () => {
    const { shouldApplyStrictCsp } = await import("../../scripts/csp-hash-inline.mjs");
    expect(shouldApplyStrictCsp({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(
      shouldApplyStrictCsp({ CODIT_STRICT_CSP: "1", NEXT_PUBLIC_SANDBOX_ORIGIN: "off" } as unknown as NodeJS.ProcessEnv),
    ).toBe(false);
    expect(shouldApplyStrictCsp({ CODIT_STRICT_CSP: "1" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(
      shouldApplyStrictCsp({
        CODIT_STRICT_CSP: "1",
        NEXT_PUBLIC_SANDBOX_ORIGIN: "https://sandbox.codit.test",
      } as unknown as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it("injeta meta CSP com o hash de cada script inline e sem unsafe-inline", async () => {
    const { injectStrictCspMeta } = await import("../../scripts/csp-hash-inline.mjs");
    const html =
      '<html><head><title>x</title></head><body><script>self.a=1</script><script src="/x.js"></script></body></html>';
    const out = injectStrictCspMeta(html);
    expect(out).toMatch(/<head><meta http-equiv="Content-Security-Policy" data-codit-strict-csp content="script-src 'self' 'wasm-unsafe-eval' blob: 'sha256-[^']+'">/);
    expect(out).not.toContain("unsafe-inline");
    expect(injectStrictCspMeta(out)).toBe(out);
  });

  it("não mexe na página isolada, senão o código do aluno pararia de rodar", async () => {
    const { listStrictCspFiles } = await import("../../scripts/csp-hash-inline.mjs");
    const dir = mkdtempSync(path.join(tmpdir(), "codit-csp-"));
    try {
      for (const name of ["index.html", "sandbox-host.html"]) writeFileSync(path.join(dir, name), "");
      expect(listStrictCspFiles(dir)).toEqual([path.join(dir, "index.html")]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import { LANGUAGE_CATALOG } from "@/modules/sandbox/language-catalog";
import {
  buildSandboxedPreviewDocument,
  buildSandboxErrorDocument,
} from "@/modules/sandbox/sandbox-runner";
import {
  transpileReactModule,
  transpileTypeScript,
  TS_TRANSPILE_MAX_SOURCE_BYTES,
} from "@/modules/sandbox/typescript-runner";

describe("typescript-runner (Sucrase on-demand)", () => {
  it("transpila o starterCode de TypeScript removendo tipos e preservando lógica", async () => {
    const result = await transpileTypeScript(LANGUAGE_CATALOG.typescript.starterCode);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.code).not.toContain("interface ");
    expect(result.code).toContain("Hello, World!");
    expect(result.code).toContain("console.log(");

    const html = buildSandboxedPreviewDocument("typescript", result.code, "run-ts-1");
    expect(html).toContain('<span class="badge">TS</span>');
    expect(html).toContain("default-src 'none'");
  });

  it("retorna erro formatado para sintaxe TypeScript inválida", async () => {
    const result = await transpileTypeScript("const x: number = ;");
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.length).toBeGreaterThan(0);
    const errDoc = buildSandboxErrorDocument("Erro ao transpilar TypeScript", result.error, "run-err");
    expect(errDoc).toContain("Erro ao transpilar TypeScript");
  });

  it("bloqueia código acima do limite máximo de bytes", async () => {
    const huge = "const a = 1;\n".repeat(Math.ceil(TS_TRANSPILE_MAX_SOURCE_BYTES / 10));
    const result = await transpileTypeScript(huge);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("excede o limite");
  });

  it("transpila um arquivo React para módulo, sem mudar a quantidade de linhas", async () => {
    const source = [
      'import React, { useState } from "react";',
      'import Botao from "./Botao";',
      "",
      "export default function App() {",
      "  const [n] = useState<number>(0);",
      "  return <Botao>{n}</Botao>;",
      "}",
    ].join("\n");
    const result = await transpileReactModule(source);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.code).toContain("require('./Botao')");
    expect(result.code).toMatch(/exports\.default = App/);
    expect(result.code).toContain(".createElement");
    expect(result.code.split("\n")).toHaveLength(source.split("\n").length);
  });
});

import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  CHAT_RUN_MAX_OUTPUT_BYTES,
  finalizeChatRun,
  formatSqlTables,
  resolveChatRunner,
  truncateChatOutput,
} from "@/modules/messaging/chat-code-runner";
import {
  buildSnippetBridgeDocument,
  buildSnippetWorkerSource,
  normalizeSnippetPayload,
  SNIPPET_SOURCE,
} from "@/modules/sandbox/js-snippet-runner";

describe("resolveChatRunner", () => {
  it("maps languages and aliases to the four isolated runners", () => {
    expect(resolveChatRunner("javascript")).toBe("javascript");
    expect(resolveChatRunner("JS")).toBe("javascript");
    expect(resolveChatRunner(" ts ")).toBe("typescript");
    expect(resolveChatRunner("typescript")).toBe("typescript");
    expect(resolveChatRunner("python")).toBe("python");
    expect(resolveChatRunner("py")).toBe("python");
    expect(resolveChatRunner("sql")).toBe("sql");
    expect(resolveChatRunner("sqlite")).toBe("sql");
  });

  it("hides the run button for other languages", () => {
    for (const language of ["html", "css", "java", "cpp", "go", "rust", "text", "", undefined, null]) {
      expect(resolveChatRunner(language)).toBeNull();
    }
  });
});

describe("truncateChatOutput", () => {
  it("keeps short output untouched", () => {
    expect(truncateChatOutput("oi")).toEqual({ text: "oi", truncated: false });
  });

  it("cuts at the 4 KB byte limit without breaking a character", () => {
    const text = "é".repeat(CHAT_RUN_MAX_OUTPUT_BYTES); // 2 bytes cada
    const result = truncateChatOutput(text);
    expect(result.truncated).toBe(true);
    expect(new TextEncoder().encode(result.text).byteLength).toBeLessThanOrEqual(CHAT_RUN_MAX_OUTPUT_BYTES);
    expect(result.text).not.toContain("�");
  });

  it("drops a half multi-byte character at the edge", () => {
    const result = truncateChatOutput("abé", 3);
    expect(result).toEqual({ text: "ab", truncated: true });
  });
});

describe("finalizeChatRun", () => {
  it("limits output plus error to about 4 KB", () => {
    const result = finalizeChatRun({ output: "x".repeat(10_000), error: "Erro" });
    expect(result.truncated).toBe(true);
    expect(result.output.length).toBe(CHAT_RUN_MAX_OUTPUT_BYTES);
    expect(result.error).toBe("Erro");
  });

  it("keeps timeout flag and trims trailing whitespace", () => {
    expect(finalizeChatRun({ output: "1\n2\n\n", error: null, timedOut: true })).toEqual({
      output: "1\n2",
      error: null,
      truncated: false,
      timedOut: true,
    });
  });
});

describe("formatSqlTables", () => {
  it("prints columns and rows", () => {
    expect(
      formatSqlTables([{ columns: ["id", "nome"], rows: [["1", "Ana"]], totalRowCount: 3 }]),
    ).toBe("id | nome\n1 | Ana\n… 2 linha(s) a mais");
  });

  it("reports changed rows when there is no result table", () => {
    expect(formatSqlTables([], 2)).toBe("2 linha(s) alterada(s).");
    expect(formatSqlTables([])).toBe("");
  });
});

describe("js snippet runner", () => {
  it("rejects payloads from other runs or sources", () => {
    expect(normalizeSnippetPayload({ source: "x", runId: "r" }, "r")).toBeNull();
    expect(normalizeSnippetPayload({ source: SNIPPET_SOURCE, runId: "other" }, "r")).toBeNull();
    expect(
      normalizeSnippetPayload(
        { source: SNIPPET_SOURCE, runId: "r", lines: ["a", 2], error: " ", truncated: true },
        "r",
      ),
    ).toEqual({ lines: ["a"], error: null, truncated: true, timedOut: false });
  });

  it("bridge document keeps a restrictive CSP and only talks to the parent", () => {
    const html = buildSnippetBridgeDocument();
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("worker-src blob:");
    expect(html).toContain("ev.source !== window.parent");
  });

  /** Roda o script do worker num contexto `vm` que imita o escopo do Worker. */
  function runWorker(code: string): Promise<Record<string, unknown>> {
    return new Promise((resolve) => {
      const blobs = new Map<string, string>();
      let counter = 0;
      const listeners: Record<string, ((event: unknown) => void)[]> = {};
      const sandbox: Record<string, unknown> = {
        console: {},
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        Blob: class {
          constructor(public parts: string[]) {}
        },
        URL: {
          createObjectURL: (blob: { parts: string[] }) => {
            counter += 1;
            const url = `blob:test/${counter}`;
            blobs.set(url, blob.parts.join(""));
            return url;
          },
          revokeObjectURL: () => undefined,
        },
        postMessage: (message: Record<string, unknown>) => resolve(message),
        addEventListener: (type: string, fn: (event: unknown) => void) => {
          (listeners[type] ??= []).push(fn);
        },
      };
      sandbox.self = sandbox;
      const context = vm.createContext(sandbox);
      sandbox.importScripts = (url: string) => {
        vm.runInContext(blobs.get(url) ?? "", context);
      };
      vm.runInContext(buildSnippetWorkerSource(), context);
      (sandbox.onmessage as (event: unknown) => void)({ data: { code, runId: "r1" } });
    });
  }

  it("captures console output, waits for timers and reports the end", async () => {
    const result = await runWorker(
      'console.log("a", 1, {b: 2}); setTimeout(function(){ console.warn("depois"); }, 5);',
    );
    expect(result).toMatchObject({
      source: SNIPPET_SOURCE,
      runId: "r1",
      lines: ["a 1 { b: 2 }", "[aviso] depois"],
      error: null,
      truncated: false,
    });
  });

  it("turns syntax and runtime errors into an error message", async () => {
    const syntax = await runWorker("console.log(");
    expect(String(syntax.error)).toMatch(/SyntaxError/);
    const runtime = await runWorker('console.log("antes"); naoExiste();');
    expect(runtime.lines).toEqual(["antes"]);
    expect(String(runtime.error)).toMatch(/ReferenceError: naoExiste is not defined/);
  });

  it("prints alert and explains that questions cannot wait for an answer here", async () => {
    const result = await runWorker('alert("oi"); console.log(prompt("Nome?")); console.table([1]);');
    expect(result.error).toBeNull();
    expect(result.lines).toEqual([
      "oi",
      expect.stringMatching(/^\[aviso\] prompt\(\)/),
      "null",
      "(índice) | Valor\n0        | 1",
    ]);
  });

  it("never embeds user code in the worker source", () => {
    expect(buildSnippetWorkerSource()).not.toContain("naoExiste");
  });
});

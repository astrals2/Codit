import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  buildAssertIframeDocument,
  buildAssertWorkerScript,
  buildTimeoutSummary,
  describeWorkerError,
  LESSON_ASSERT_TIMEOUT_MS,
  LESSON_RUNNER_SOURCE,
  normalizeRunnerPayload,
} from "@/modules/learning/assert-runner";
import type { LessonTestCase } from "@/modules/learning/learning-schemas";

const SAMPLE_CASES: LessonTestCase[] = [
  {
    id: "c1",
    label: "Soma simples",
    expression: "soma(2, 3)",
    expected: 5,
  },
  {
    id: "c2",
    label: "Soma com negativos",
    expression: "soma(-1, 4)",
    expected: 3,
  },
];

describe("learning assert-runner", () => {
  it("builds an isolated worker script with self.postMessage and deepEqual", () => {
    const script = buildAssertWorkerScript(
      "function soma(a, b) { return a + b; }",
      SAMPLE_CASES,
      "run-1",
    );

    expect(script).toContain("self.postMessage");
    expect(script).toContain('"run-1"');
    expect(script).toContain(LESSON_RUNNER_SOURCE);
    expect(script).toContain("soma(2, 3)");
    expect(script).not.toContain("new Function");
    expect(script).not.toContain("eval(");
  });

  it("builds a sandboxed iframe document with CSP and escapes closing script tags", () => {
    const doc = buildAssertIframeDocument(
      "const x = '</script><img src=x>';",
      SAMPLE_CASES,
      "run-2",
    );

    expect(doc).toContain('http-equiv="Content-Security-Policy"');
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("<\\/script>");
    expect(doc).toContain("window.parent.postMessage");
  });

  it("produces a timeout summary marking all cases as failed after 4s", () => {
    const summary = buildTimeoutSummary(
      "run-timeout",
      SAMPLE_CASES,
      LESSON_ASSERT_TIMEOUT_MS,
    );

    expect(LESSON_ASSERT_TIMEOUT_MS).toBe(4000);
    expect(summary.timedOut).toBe(true);
    expect(summary.passed).toBe(false);
    expect(summary.passedCount).toBe(0);
    expect(summary.totalCount).toBe(2);
    expect(summary.runtimeError).toContain("Tempo limite excedido");
    expect(summary.results.every((r) => !r.passed && r.actualFormatted === "timeout")).toBe(true);
  });

  it("normalizes valid postMessage payloads and rejects mismatched runId or source", () => {
    expect(
      normalizeRunnerPayload(
        { source: "other", runId: "run-3", results: [] },
        "run-3",
        SAMPLE_CASES,
      ),
    ).toBeNull();

    expect(
      normalizeRunnerPayload(
        { source: LESSON_RUNNER_SOURCE, runId: "wrong", results: [] },
        "run-3",
        SAMPLE_CASES,
      ),
    ).toBeNull();

    const ok = normalizeRunnerPayload(
      {
        source: LESSON_RUNNER_SOURCE,
        runId: "run-3",
        executionMs: 12.6,
        runtimeError: null,
        consoleLines: ["debug 1"],
        results: [
          {
            id: "c1",
            label: "Soma simples",
            expression: "soma(2, 3)",
            passed: true,
            expectedFormatted: "5",
            actualFormatted: "5",
          },
          {
            id: "c2",
            label: "Soma com negativos",
            expression: "soma(-1, 4)",
            passed: true,
            expectedFormatted: "3",
            actualFormatted: "3",
          },
        ],
      },
      "run-3",
      SAMPLE_CASES,
    );

    expect(ok).not.toBeNull();
    expect(ok?.passed).toBe(true);
    expect(ok?.passedCount).toBe(2);
    expect(ok?.totalCount).toBe(2);
    expect(ok?.executionMs).toBe(13);
    expect(ok?.consoleLines).toEqual(["debug 1"]);
  });

  it("executes generated worker harness accurately via Function for green and red cases", () => {
    const messages: unknown[] = [];
    const userCode = "function soma(a, b) { console.log('run', a, b); return a + b; }";
    const harness = buildAssertWorkerScript(userCode, SAMPLE_CASES, "run-eval");

    const runner = new Function("self", harness);
    runner({ postMessage: (msg: unknown) => messages.push(msg) });

    expect(messages).toHaveLength(1);
    const normalized = normalizeRunnerPayload(messages[0], "run-eval", SAMPLE_CASES);
    expect(normalized?.passed).toBe(true);
    expect(normalized?.passedCount).toBe(2);
    expect(normalized?.consoleLines).toContain("run 2 3");

    const brokenMessages: unknown[] = [];
    const brokenHarness = buildAssertWorkerScript(
      "function soma(a, b) { return a - b; }",
      SAMPLE_CASES,
      "run-fail",
    );
    new Function("self", brokenHarness)({
      postMessage: (msg: unknown) => brokenMessages.push(msg),
    });
    const failed = normalizeRunnerPayload(
      brokenMessages[0],
      "run-fail",
      SAMPLE_CASES,
    );
    expect(failed?.passed).toBe(false);
    expect(failed?.passedCount).toBe(0);
    expect(failed?.results[0]?.actualFormatted).toBe("-1");
  });

  describe("o que o aluno vê quando algo dá errado", () => {
    function run(userCode: string, cases: LessonTestCase[] = SAMPLE_CASES) {
      const messages: unknown[] = [];
      const script = buildAssertWorkerScript(userCode, cases, "run-x");
      const worker: Record<string, unknown> = {
        postMessage: (message: unknown) => messages.push(message),
        performance,
        console: { trace: () => undefined },
      };
      worker.self = worker;
      runInNewContext(script, worker, {
        filename: "blob:http://localhost:3000/3f2a",
        timeout: LESSON_ASSERT_TIMEOUT_MS,
      });
      return normalizeRunnerPayload(messages[0], "run-x", cases);
    }
    const right = "function soma(a, b) { return a + b; }";

    it("aceita os outros métodos do console sem reprovar a solução certa", () => {
      const summary = run(
        `${right}\nconsole.table([{ n: 1 }]); console.info("oi"); console.debug({ a: NaN }); console.count(); console.trace("x");`,
      );
      expect(summary?.passed).toBe(true);
      expect(summary?.consoleLines).toEqual([
        "(índice) | n\n0        | 1",
        "oi",
        "{ a: NaN }",
        "default: 1",
      ]);
    });

    it("mostra até 200 linhas e avisa quando corta", () => {
      const summary = run(`${right}\nfor (let i = 1; i <= 300; i++) console.log(i);`);
      expect(summary?.consoleLines).toHaveLength(201);
      expect(summary?.consoleLines[199]).toBe("200");
      expect(summary?.consoleLines[200]).toContain("cortada em 200 linhas");
    });

    it("aponta a linha do erro no código e dentro de uma função testada", () => {
      expect(run("const a = 1;\n\nnaoExiste();")?.runtimeError).toBe(
        "ReferenceError: naoExiste is not defined (linha 3)",
      );
      const inside = run("function soma(a, b) {\n  return a.total.x + b;\n}");
      expect(inside?.runtimeError).toBeNull();
      expect(inside?.results[0]?.errorMessage).toMatch(/^TypeError: .*\(linha 2\)$/);
      // Erro na expressão do teste não é uma linha do aluno.
      expect(run("const outra = 1;")?.results[0]?.errorMessage).toBe(
        "ReferenceError: soma is not defined",
      );
    });

    it("mostra o valor devolvido mesmo quando JSON não o representa", () => {
      const shown = (code: string) => run(code)?.results[0]?.actualFormatted;
      expect(shown("function soma() {}")).toBe("undefined");
      expect(shown("function soma() { return NaN; }")).toBe("NaN");
      expect(shown("function soma() { return soma; }")).toBe("[Function: soma]");
      expect(shown("function soma() { return '5'; }")).toBe('"5"');
      expect(shown("function soma() { return new Map([[1, 2]]); }")).toBe("Map(1) { 1 => 2 }");
    });

    it("para o laço infinito e diz a linha, mantendo o que já foi impresso", () => {
      const summary = run("console.log('antes');\nlet i = 0;\nwhile (true) i++;");
      expect(summary?.runtimeError).toMatch(/O laço da linha 3 foi interrompido/);
      expect(summary?.consoleLines).toEqual(["antes"]);
    });

    it("alert imprime; prompt e confirm avisam e respondem como quem cancela", () => {
      const summary = run(`${right}\nalert("oi"); console.log(prompt("Nome?"), confirm("Ok?"));`);
      expect(summary?.passed).toBe(true);
      expect(summary?.consoleLines).toEqual([
        "oi",
        expect.stringMatching(/^\[aviso\] prompt\(\)/),
        expect.stringMatching(/^\[aviso\] confirm\(\)/),
        "null false",
      ]);
    });

    it("deixa o aluno usar alert, prompt e confirm como nomes de variável", () => {
      expect(run(`const alert = 1, prompt = 2;\nlet confirm = 3;\n${right}`)?.passed).toBe(true);
    });

    it("traduz o erro de sintaxe com a linha do aluno", () => {
      const script = buildAssertWorkerScript("let a = 1;\nconst b = ;", SAMPLE_CASES, "r");
      const line = script.split("\n").indexOf("const b = ;") + 1;
      expect(
        describeWorkerError("Uncaught SyntaxError: Unexpected token ';'", line, script, "let a = 1;\nconst b = ;"),
      ).toBe("SyntaxError: Unexpected token ';' (linha 2)");
      expect(
        describeWorkerError("Uncaught SyntaxError: Unexpected token ')'", script.split("\n").length, script, "x"),
      ).toMatch(/chaves, parênteses e aspas/);
    });
  });

  it("protege os laços dos <script> das lições de HTML", () => {
    const doc = buildAssertIframeDocument(
      "",
      SAMPLE_CASES,
      "run-html",
      "<p>oi</p><script>\nwhile (true) {}\n</script>",
    );
    expect(doc).toContain("while (true) {__coditTick(1);}");
    expect(doc).toContain("__coditTick = ");
  });
});

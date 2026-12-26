import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  buildSandboxGuestScript,
  parseSandboxLogs,
  parseSandboxReplayMessage,
  SANDBOX_MAX_CONSOLE_MESSAGES,
  withSandboxReplay,
  type SandboxReplay,
} from "@/modules/sandbox/guest";

const REPLAY: SandboxReplay = {
  seed: 7,
  answers: [{ kind: "prompt", message: "Nome?", value: "</script><b>$&" }],
  storage: { tarefas: "[]" },
};

function message(extra: Record<string, unknown> = {}) {
  return {
    source: "codit-sandbox",
    type: "replay",
    restart: true,
    ...REPLAY,
    ...extra,
  };
}

describe("sandbox guest (o que roda antes do código do aluno)", () => {
  it("gera scripts válidos e nunca mistura o runId como código", () => {
    const html = buildSandboxGuestScript('r"1');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
      (match) => match[1] ?? "",
    );
    expect(scripts).toHaveLength(2);
    // Só compila: rodar exige um navegador (coberto em tests/e2e/studio-runtime.spec.ts).
    for (const script of scripts) {
      expect(() =>
        runInNewContext(`(function () {${script}\n})`),
      ).not.toThrow();
    }
    expect(html).toContain('"runId":"r\\"1"');
    // O teste de linhas depende de o `throw` ficar na quarta linha do bloco.
    expect(scripts[1]?.split("\n")[3]).toBe("throw window.__coditLineProbe;");
  });

  it("leva as respostas para a próxima execução sem fechar o <script>", () => {
    const html = withSandboxReplay(buildSandboxGuestScript("r"), REPLAY);
    expect(html).not.toContain('"__CODIT_REPLAY__"');
    expect(html).toContain("\\u003c/script>\\u003cb>$&");
    expect(withSandboxReplay("<p>x</p>", null)).toBe("<p>x</p>");
  });

  it("aceita só o aviso no formato certo", () => {
    expect(parseSandboxReplayMessage(message())).toEqual({
      restart: true,
      replay: REPLAY,
    });
    expect(
      parseSandboxReplayMessage(message({ restart: "sim" }))?.restart,
    ).toBe(false);
    for (const invalid of [
      null,
      "x",
      message({ source: "outro" }),
      message({ type: "logs" }),
      message({ seed: "7" }),
      message({ answers: [{ kind: "eval", message: "x", value: null }] }),
      message({
        answers: Array.from({ length: 201 }, () => REPLAY.answers[0]),
      }),
      message({ storage: null }),
      message({ storage: { grande: "x".repeat(70_000) } }),
    ]) {
      expect(parseSandboxReplayMessage(invalid)).toBeNull();
    }
  });

  it("limita e normaliza as linhas de console recebidas", () => {
    expect(
      parseSandboxLogs([
        { level: "warn", text: "a" },
        { level: "x", text: "b" },
        { text: 1 },
        null,
      ]),
    ).toEqual([
      { level: "warn", text: "a" },
      { level: "log", text: "b" },
    ]);
    expect(parseSandboxLogs("x")).toEqual([]);
    const flood = Array.from({ length: 2000 }, () => ({
      level: "log",
      text: "x",
    }));
    expect(parseSandboxLogs(flood)).toHaveLength(
      SANDBOX_MAX_CONSOLE_MESSAGES + 1,
    );
  });
});

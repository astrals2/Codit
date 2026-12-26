import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { guardLoops } from "@/modules/sandbox/loop-guard";

/** Roda o código protegido com um freio que para na volta `limit`. */
function run(
  source: string,
  limit = 1000,
): { value: unknown; lines: number[] } {
  const lines: number[] = [];
  const value = runInNewContext(guardLoops(source), {
    __coditTick(line: number) {
      lines.push(line);
      if (lines.length > limit) throw new Error(`parou na linha ${line}`);
    },
  }) as unknown;
  return { value, lines };
}

describe("guardLoops", () => {
  it("mantém o resultado de todos os tipos de laço, com e sem chaves", () => {
    const source = `
let s = 0;
for (let i = 0; i < 3; i++) { s += i }
for (let i = 0; i < 2; i++) for (const x of [1, 2]) s += x;
for (const k in { a: 1, b: 2 }) s++
let n = 0;
while (n < 3) n++
do n--; while (n > 0)
do { n++ } while (n < 2)
fora: for (;;) { while (true) { n++; if (n > 5) break fora; continue fora } }
[s, n].join()`;
    expect(run(source).value).toBe("11,6");
  });

  it("para o laço infinito e informa a linha dele", () => {
    expect(() => run("let a = 1;\nwhile (true) {}")).toThrow(
      "parou na linha 2",
    );
    expect(() => run("while (true);")).toThrow("parou na linha 1");
    expect(() => run("\n\nfor (;;) { try { x() } catch {} }")).toThrow(
      "parou na linha 3",
    );
  });

  it("não muda a quantidade de linhas do código", () => {
    const source =
      "for (let i = 0;\n  i < 2;\n  i++)\n{\n  a\n}\nwhile (x)\n  y()\n";
    expect(guardLoops(source).split("\n")).toHaveLength(
      source.split("\n").length,
    );
  });

  it("não mexe em texto, regex, comentário ou código sem laço", () => {
    for (const source of [
      'const a = "while (true) {}";',
      "const r = /for(;;)/;",
      "// while (true) {}\nconst t = `do {} while (1)`;",
      "const doing = 1;",
    ]) {
      expect(guardLoops(source)).toBe(source);
    }
  });

  it("devolve o código intacto quando há erro de sintaxe, para o erro real aparecer", () => {
    const source = "while (true) {}\nconst a = ;";
    expect(guardLoops(source)).toBe(source);
  });
});

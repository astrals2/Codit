import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { CONSOLE_FORMAT_SOURCE } from "@/modules/sandbox/console-format";

/** Roda a expressão no mesmo ambiente em que o formatador vive (iframe ou worker). */
function print(args: string): string {
  return runInNewContext(
    `${CONSOLE_FORMAT_SOURCE}\n__coditFormat([${args}])`,
  ) as string;
}

describe("console-format (o que o aluno lê no console)", () => {
  it("mostra NaN, undefined, infinito e -0 em vez de null ou vazio", () => {
    expect(print("NaN")).toBe("NaN");
    expect(print("undefined")).toBe("undefined");
    expect(print("Infinity, -0, null, true, 10n")).toBe(
      "Infinity -0 null true 10n",
    );
    expect(print("[1, undefined, NaN]")).toBe("[1, undefined, NaN]");
  });

  it("imprime textos sem aspas soltos e com aspas dentro de estruturas", () => {
    expect(print("'nome', 'Ana'")).toBe("nome Ana");
    expect(print("['Ana', 1]")).toBe('["Ana", 1]');
  });

  it("mostra objetos com todos os campos, inclusive undefined e funções", () => {
    expect(print("{ nome: 'Ana', idade: 3, 'meu-campo': undefined }")).toBe(
      '{ nome: "Ana", idade: 3, "meu-campo": undefined }',
    );
    expect(print("{}")).toBe("{}");
    expect(print("{ falar() {} }")).toBe("{ falar: [Function: falar] }");
    expect(
      print("new (class Pessoa { constructor() { this.nome = 'Ana'; } })()"),
    ).toBe('Pessoa { nome: "Ana" }');
  });

  it("mostra Map, Set, Date, RegExp, erro, função e classe", () => {
    expect(print("new Map([['a', 1]])")).toBe('Map(1) { "a" => 1 }');
    expect(print("new Set([1, 2])")).toBe("Set(2) { 1, 2 }");
    expect(print("new Date(0)")).toBe("1970-01-01T00:00:00.000Z");
    expect(print("new Date('x')")).toBe("Invalid Date");
    expect(print("/a+/g")).toBe("/a+/g");
    expect(print("new TypeError('falhou')")).toBe("TypeError: falhou");
    expect(print("function soma() {}")).toBe("[Function: soma]");
    expect(print("class Conta {}")).toBe("[class Conta]");
    expect(print("Promise.resolve(1)")).toBe("Promise {}");
  });

  it("não quebra com ciclo, profundidade, lista longa ou getter que lança", () => {
    expect(print("(() => { const a = { n: 1 }; a.eu = a; return a; })()")).toBe(
      "{ n: 1, eu: [Circular] }",
    );
    expect(print("{ a: { b: { c: { d: { e: 1 } } } } }")).toBe(
      "{ a: { b: { c: { d: [Object] } } } }",
    );
    expect(print("Array.from({ length: 103 }, (_, i) => i)")).toMatch(
      /99, … mais 3\]$/,
    );
    expect(print("{ get x() { throw new Error('não') } }")).toBe(
      "{ x: [erro ao ler] }",
    );
  });

  it("troca %s, %d, %f, %o e %c como o console do navegador", () => {
    expect(print("'%s tem %d anos', 'Ana', 12.7")).toBe("Ana tem 12 anos");
    expect(print("'%cColorido', 'color: red'")).toBe("Colorido");
    expect(print("'%o e %f', { a: 1 }, 1.5, 'fim'")).toBe("{ a: 1 } e 1.5 fim");
    expect(print("'100% certo', 1")).toBe("100% certo 1");
    expect(print("'50%', 'x'")).toBe("50% x");
  });
});

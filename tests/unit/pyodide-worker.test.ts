import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { loadPyodide } from "pyodide";

// O worker publicado, com o mesmo Pyodide do site, sem navegador.
const workerSource = readFileSync(
  join(process.cwd(), "public/workers/pyodide-runner.worker.js"),
  "utf8",
);

type WorkerMessage = Record<string, unknown> & {
  source?: string;
  type?: string;
};

const posted: WorkerMessage[] = [];
const workerScope: {
  postMessage: (message: WorkerMessage) => void;
  onmessage?: (event: { data: unknown }) => void;
} = { postMessage: (message) => posted.push(message) };

function request(message: Record<string, unknown>): Promise<WorkerMessage[]> {
  posted.length = 0;
  workerScope.onmessage?.({ data: { runId: "r1", ...message } });
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const poll = setInterval(() => {
      const finished = posted.some(
        (item) =>
          item.source &&
          (!item.type || item.type === "result") &&
          "executionMs" in item,
      );
      if (finished) {
        clearInterval(poll);
        resolve([...posted]);
      } else if (Date.now() - startedAt > 20_000) {
        clearInterval(poll);
        reject(
          new Error(`sem resposta: ${JSON.stringify(posted).slice(0, 400)}`),
        );
      }
    }, 5);
  });
}

async function run(code: string, extra: Record<string, unknown> = {}) {
  const messages = await request({
    type: "exec",
    code,
    live: true,
    answers: [],
    ...extra,
  });
  const result = messages.at(-1)! as unknown as {
    stdout: string;
    stderr: string;
    truncated: boolean;
    runtimeError: string | null;
    question: string | null;
  };
  return { ...result, messages };
}

async function lesson(userCode: string, testCases: readonly unknown[]) {
  const messages = await request({ type: "run", userCode, testCases });
  return messages.at(-1)! as unknown as {
    runtimeError: string | null;
    consoleLines: string[];
    results: Array<Record<string, unknown>>;
  };
}

beforeAll(async () => {
  const indexURL = join(process.cwd(), "node_modules/pyodide/");
  new Function("self", "importScripts", "loadPyodide", workerSource)(
    workerScope,
    () => undefined,
    () => loadPyodide({ indexURL }),
  );
  await request({ type: "exec", code: "pass" });
}, 30_000);

describe("worker do Python: programas do Estúdio", () => {
  it("input() pausa com a pergunta e continua com a resposta", async () => {
    const code =
      'nome = input("Seu nome: ")\nidade = int(input("Idade: "))\nprint(nome, idade + 1)';
    const first = await run(code);
    expect(first).toMatchObject({
      stdout: "Seu nome: ",
      stderr: "",
      question: "Seu nome: ",
    });

    const second = await run(code, { answers: ["Ana"] });
    expect(second).toMatchObject({
      stdout: "Seu nome: Ana\nIdade: ",
      question: "Idade: ",
    });

    const last = await run(code, { answers: ["Ana", "20"] });
    expect(last).toMatchObject({
      stdout: "Seu nome: Ana\nIdade: 20\nAna 21\n",
      question: null,
      runtimeError: null,
    });
  });

  it("um except genérico ou um finally não engole a pausa", async () => {
    const code = `while True:
    try:
        n = int(input("Número: "))
        break
    except:
        print("Inválido")
    finally:
        print("fim da tentativa")
print("Dobro:", n * 2)`;
    const first = await run(code);
    expect(first).toMatchObject({ stdout: "Número: ", question: "Número: " });
    const last = await run(code, { answers: ["abc", "4"] });
    expect(last.stdout).toBe(
      "Número: abc\nInválido\nfim da tentativa\nNúmero: 4\nfim da tentativa\nDobro: 8\n",
    );
  });

  it("aceita várias linhas coladas e lê sys.stdin até o fim do que foi digitado", async () => {
    const two = await run("a = int(input())\nb = int(input())\nprint(a + b)", {
      answers: ["3\n4"],
    });
    expect(two.stdout).toBe("3\n4\n7\n");
    const loop = await run(
      "import sys\nprint(sum(int(l) for l in sys.stdin))",
      {
        answers: ["1\n2\n3"],
      },
    );
    expect(loop.stdout).toBe("1\n2\n3\n6\n");
    const all = await run("import sys\nprint(len(sys.stdin.read().split()))", {
      answers: ["a b\nc"],
    });
    expect(all.stdout).toBe("a b\nc\n3\n");
  });

  it("sorteios continuam iguais quando o programa recomeça com a resposta", async () => {
    const code =
      'import random\nn = random.randint(1, 10**9)\nprint(n)\ninput("Palpite: ")\nprint(n)';
    const first = await run(code, { seed: 7 });
    const last = await run(code, { seed: 7, answers: ["1"] });
    expect(last.stdout.startsWith(first.stdout)).toBe(true);
    expect((await run(code, { seed: 8 })).stdout).not.toBe(first.stdout);
  });

  it("sem lugar para digitar, explica em vez de mostrar um erro de sistema", async () => {
    const result = await run('input("Nome: ")', { answers: undefined });
    expect(result.runtimeError).toContain(
      "EOFError: input() não funciona aqui",
    );
    expect(result.runtimeError).toContain("Estúdio");
  });

  it("sys.exit() encerra o programa sem perder o que já saiu", async () => {
    const normal = await run(
      'import sys\nprint("antes")\nsys.exit(0)\nprint("nunca")',
    );
    expect(normal).toMatchObject({
      stdout: "antes\n",
      stderr: "",
      runtimeError: null,
    });
    const failure = await run('import sys\nsys.exit("faltou o arquivo")');
    expect(failure).toMatchObject({
      stderr: "faltou o arquivo\nO programa terminou com o código 1.\n",
      runtimeError: null,
    });
    expect((await run('print("a")\nexit()')).stdout).toBe("a\n");
  });

  it("o traceback mostra só o código da pessoa", async () => {
    const result = await run('import util\nprint("antes")\nutil.dividir(1)', {
      entryFile: "main.py",
      files: { "util.py": "def dividir(x):\n    return x / 0\n" },
    });
    expect(result.stdout).toBe("antes\n");
    expect(result.runtimeError).toBe("ZeroDivisionError: division by zero");
    expect(result.stderr).toBe(`Traceback (most recent call last):
  File "main.py", line 3, in <module>
    util.dividir(1)
  File "util.py", line 2, in dividir
    return x / 0
           ~~^~~
ZeroDivisionError: division by zero
`);
    const syntax = await run('print("oi"');
    expect(syntax.stderr).toBe(`  File "main.py", line 1
    print("oi"
         ^
SyntaxError: '(' was never closed
`);
  });

  it("um arquivo renomeado deixa de existir na execução seguinte", async () => {
    await run("import velho", { files: { "velho.py": "x = 1" } });
    const result = await run("import velho", { files: { "novo.py": "x = 1" } });
    expect(result.runtimeError).toBe(
      "ModuleNotFoundError: No module named 'velho'",
    );
    expect(result.stderr).toContain('O módulo "velho" não está disponível');
  });

  it("a saída chega ao vivo, linha a linha, e respeita o limite", async () => {
    const { messages } = await run(
      'print("a")\nprint("b", end="")\nprint("c")',
    );
    expect(
      messages
        .filter((item) => item.type === "output")
        .map((item) => item.value),
    ).toEqual(["a\n", "bc\n"]);
    const long = await run(
      "while len('x') and True:\n    print('x' * 1000)\n    n = globals().get('n', 0) + 1\n    if n > 40: break",
    );
    expect(long.truncated).toBe(true);
    expect(long.stdout.length).toBe(16 * 1024);
  });

  it("time.sleep avisa quanto vai esperar e não espera de novo ao recomeçar", async () => {
    const code =
      'import time\ntime.sleep(0.2)\ninput("?")\ntime.sleep(0.01)\nprint("fim")';
    const first = await run(code);
    expect(first.messages.filter((item) => item.type === "sleep")).toHaveLength(
      1,
    );
    const startedAt = Date.now();
    const last = await run(code, { answers: ["x"] });
    expect(Date.now() - startedAt).toBeLessThan(180);
    expect(last.stdout).toBe("?x\nfim\n");
  });

  it("funciona o que os cursos usam: asyncio.run, limpar a tela, unittest e __main__", async () => {
    const asyncProgram = `import asyncio
async def tarefa(n):
    await asyncio.sleep(0.01 * n)
    print("fim", n)
    return n
async def main():
    print(await asyncio.gather(tarefa(2), tarefa(1)))
asyncio.run(main())
print("depois")`;
    expect((await run(asyncProgram)).stdout).toBe(
      "fim 1\nfim 2\n[2, 1]\ndepois\n",
    );
    expect(
      (
        await run(
          'import os\nprint("a")\nos.system("cls" if os.name == "nt" else "clear")\nprint("b")',
        )
      ).stdout,
    ).toBe("b\n");
    const tests = `import unittest
class T(unittest.TestCase):
    def test_soma(self): self.assertEqual(1 + 1, 2)
if __name__ == "__main__":
    unittest.main()`;
    expect((await run(tests)).stderr).toContain("Ran 1 test");
  });

  it("nada de uma execução muda a seguinte", async () => {
    await run(
      "import sys, time\nsys.setrecursionlimit(5000)\nsys.stdout = None\ntime.sleep = None",
    );
    const result = await run(
      "import sys, time\ntime.sleep(0)\nprint(sys.getrecursionlimit())",
    );
    expect(result).toMatchObject({ stdout: "1000\n", stderr: "" });
  });
});

describe("worker do Python: lições", () => {
  const cases = [
    { id: "1", label: "soma", expression: "soma(2, 3)", expected: 5 },
  ];

  it("aprova a solução e mostra os valores como o Python mostra", async () => {
    const ok = await lesson("def soma(a, b):\n    return a + b", cases);
    expect(ok.results[0]).toMatchObject({ passed: true, actualFormatted: "5" });
    const wrong = await lesson("def pares(l):\n    return (2, None, True)", [
      {
        id: "1",
        label: "pares",
        expression: "pares([2])",
        expected: [2, null, true],
      },
    ]);
    expect(wrong.results[0]).toMatchObject({
      passed: false,
      expectedFormatted: "[2, None, True]",
      actualFormatted: "(2, None, True)",
    });
  });

  it("diz a linha do erro, dentro e fora da função", async () => {
    const syntax = await lesson("def soma(a, b):\nreturn a + b", cases);
    expect(syntax.runtimeError).toMatch(/^IndentationError: .+ \(linha 2\)$/);
    const inside = await lesson(
      "def soma(a, b):\n    c = a + b\n    return c / 0",
      cases,
    );
    expect(inside.results[0]?.errorMessage).toBe(
      "ZeroDivisionError: division by zero (linha 3)",
    );
  });

  it("sys.exit() no fim do arquivo não reprova, e input() é explicado", async () => {
    const exits = await lesson(
      'import sys\ndef soma(a, b):\n    return a + b\nprint("pronto")\nsys.exit()',
      cases,
    );
    expect(exits).toMatchObject({
      runtimeError: null,
      consoleLines: ["pronto"],
    });
    expect(exits.results[0]).toMatchObject({ passed: true });
    const asks = await lesson(
      "n = int(input())\ndef soma(a, b):\n    return a + b",
      cases,
    );
    expect(asks.runtimeError).toContain("input() não funciona aqui");
    expect(asks.runtimeError).toContain("(linha 1)");
  });
});

describe("worker do Python: passo a passo", () => {
  it("segue as linhas, trata sys.exit() como fim e explica input()", async () => {
    const trace = (code: string) =>
      request({ type: "trace", code, expression: "" });
    const steps = (await trace("a = 1\nb = a + 1\nprint(b)")).at(-1)!;
    expect(steps).toMatchObject({
      output: "2\n",
      error: null,
      limitReached: false,
    });
    expect(
      (steps.steps as Array<{ line: number }>).map((step) => step.line),
    ).toEqual([1, 2, 3]);
    expect((await trace("import sys\nsys.exit()")).at(-1)).toMatchObject({
      error: null,
    });
    const asks = (await trace("n = input()")).at(-1) as {
      error: { message: string; line: number };
    };
    expect(asks.error).toMatchObject({ line: 1 });
    expect(asks.error.message).toContain("input() não funciona aqui");
  });
});

import { Script, runInNewContext } from "node:vm";
import { version as reactVersion } from "react";
import { describe, expect, it } from "vitest";
import {
  buildReactDocument,
  collectReactModules,
} from "@/modules/sandbox/react-preview";
import { buildReactSandboxRuntime } from "../../scripts/build-react-sandbox.mjs";

describe("react-preview", () => {
  it("segue os imports do projeto e deixa de fora o que ninguém usa", async () => {
    const result = await collectReactModules(
      {
        "src/App.jsx":
          'import Botao from "./componentes/Botao";\nimport "./App.css";\nimport dados from "../dados.json";\nexport default () => <Botao>{dados.n}</Botao>;',
        "src/componentes/Botao.jsx":
          'import { useState } from "react";\nimport App from "../App";\nexport default function Botao() { return <button>{useState(0)[0]}</button>; }',
        "src/App.css": ".a { color: red }",
        "dados.json": '{ "n": 1 }',
        "rascunho.jsx": "isto não compila <<<",
      },
      "src/App.jsx",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      result.modules.map(({ fileName, kind }) => `${kind} ${fileName}`),
    ).toEqual([
      "script src/App.jsx",
      "script src/componentes/Botao.jsx",
      "style src/App.css",
      "json dados.json",
    ]);
    expect(result.modules[0]?.code).toContain(
      "require('src/componentes/Botao.jsx')",
    );
    expect(result.modules[1]?.code).toContain("require('src/App.jsx')");
  });

  it("aponta arquivo e linha do erro de sintaxe, mesmo em arquivo importado", async () => {
    const result = await collectReactModules(
      { "App.jsx": 'import "./B";', "B.jsx": "const a = 1;\nconst b = <div>;" },
      "App.jsx",
    );
    expect(result).toEqual({
      ok: false,
      error: expect.stringMatching(/^B\.jsx, linha 2: /) as string,
    });
  });

  it("mantém o caminho escrito pelo aluno quando o arquivo não existe", async () => {
    const result = await collectReactModules(
      { "App.jsx": 'import "./Falta";' },
      "App.jsx",
    );
    expect(result.ok && result.modules[0]?.code).toContain(
      "require('./Falta')",
    );
  });

  it("monta o documento com o código do aluno protegido e nomeado", () => {
    const html = buildReactDocument(
      [
        {
          fileName: "App.jsx",
          kind: "script",
          code: 'const a = "</script>";\nwhile (a) {}',
        },
        {
          fileName: "App.css",
          kind: "style",
          code: "</style><script>1</script>",
        },
      ],
      "App.jsx",
      "/* react */",
      "run-1",
    );
    expect(html).toContain(
      'const a = "<\\/script>";\nwhile (a) {__coditTick(2);}',
    );
    expect(html).toContain("//# sourceURL=App.jsx");
    expect(html).not.toContain("</style><script>1");
    expect(html).toContain('__coditStart("App.jsx")');
  });

  it("o script gerado contém o React instalado e funciona sozinho", () => {
    const runtime = buildReactSandboxRuntime();
    expect(() => new Script(runtime)).not.toThrow();
    const version = runInNewContext(
      `${runtime}; var m = { exports: {} }; window.__coditPackages.react(m, m.exports, null, { env: { NODE_ENV: "development" } }); m.exports.version`,
      { window: {} },
    ) as string;
    expect(version).toBe(reactVersion);
  });
});

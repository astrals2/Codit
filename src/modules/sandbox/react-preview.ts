import { buildSandboxGuestScript } from "@/modules/sandbox/guest";
import { resolveRelativePath } from "@/modules/sandbox/sandbox-files";
import {
  buildSandboxErrorDocument,
  escapeClosingTag,
  prepareScript,
  SANDBOX_CSP_META,
} from "@/modules/sandbox/sandbox-runner";
import { transpileReactModule } from "@/modules/sandbox/typescript-runner";

/** Gerado por scripts/build-react-sandbox.mjs. */
const REACT_RUNTIME_URL = "/sandbox/react.js";
const IMPORT_SUFFIXES = [
  "",
  ".jsx",
  ".js",
  ".mjs",
  ".tsx",
  ".ts",
  ".css",
  ".json",
  "/index.jsx",
  "/index.js",
  "/index.tsx",
  "/index.ts",
];

let runtimePromise: Promise<string> | null = null;

function loadReactRuntime(): Promise<string> {
  runtimePromise ??= fetch(REACT_RUNTIME_URL)
    .then((response) => {
      if (!response.ok)
        throw new Error(`React da prévia indisponível (${response.status}).`);
      return response.text();
    })
    .catch((error: unknown) => {
      runtimePromise = null;
      throw error;
    });
  return runtimePromise;
}

export interface ReactModule {
  fileName: string;
  kind: "script" | "style" | "json";
  code: string;
}

export type ReactModulesResult =
  { ok: true; modules: ReactModule[] } | { ok: false; error: string };

/**
 * Transpila o arquivo principal e tudo o que ele importa do projeto, trocando
 * cada `./caminho` pelo nome do arquivo. O que não existe fica como está e vira
 * um erro claro, na linha do `import`, quando a prévia rodar.
 */
export async function collectReactModules(
  files: Readonly<Record<string, string>>,
  entryFile: string,
): Promise<ReactModulesResult> {
  const modules: ReactModule[] = [];
  const queue = [entryFile];
  const seen = new Set(queue);

  for (
    let fileName = queue.shift();
    fileName !== undefined;
    fileName = queue.shift()
  ) {
    const source = files[fileName] ?? "";
    if (/\.(?:css|json)$/i.test(fileName)) {
      modules.push({
        fileName,
        kind: /\.css$/i.test(fileName) ? "style" : "json",
        code: source,
      });
      continue;
    }

    const output = await transpileReactModule(source);
    if (!output.ok) {
      const place = output.line === undefined ? "" : `, linha ${output.line}`;
      return { ok: false, error: `${fileName}${place}: ${output.error}` };
    }

    const owner = fileName;
    const code = output.code.replace(
      /\brequire\((["'])(\.[^"']*)\1\)/g,
      (full, quote: string, reference: string) => {
        const path = resolveRelativePath(owner, reference);
        const target = IMPORT_SUFFIXES.map(
          (suffix) => `${path ?? ""}${suffix}`,
        ).find((name) => Object.prototype.hasOwnProperty.call(files, name));
        if (!target) return full;
        if (!seen.has(target)) {
          seen.add(target);
          queue.push(target);
        }
        return `require(${quote}${target}${quote})`;
      },
    );
    modules.push({ fileName, kind: "script", code });
  }
  return { ok: true, modules };
}

/** `require` da prévia: pacotes do React, arquivos do projeto e o componente inicial. */
const REACT_LOADER_SCRIPT = String.raw`<script>
(function () {
  var packages = window.__coditPackages;
  var files = {};
  var cache = {};
  var mounted = false;
  delete window.__coditPackages;

  function load(name, factory) {
    if (cache[name]) return cache[name].exports;
    var module = cache[name] = { exports: {} };
    factory.call(module.exports, module, module.exports, requireModule, { env: { NODE_ENV: "development" } });
    return module.exports;
  }
  function requireModule(name) {
    if (Object.prototype.hasOwnProperty.call(packages, name)) return load(name, packages[name]);
    if (Object.prototype.hasOwnProperty.call(files, name)) return load(name, files[name]);
    throw new Error(name.charAt(0) === "."
      ? "Arquivo não encontrado no projeto: " + name
      : "O pacote \"" + name + "\" não existe na prévia. Use react, react-dom ou arquivos do projeto.");
  }

  var React = window.React = requireModule("react");
  var client = window.ReactDOM = requireModule("react-dom/client");
  var createRoot = client.createRoot;
  client.createRoot = function () {
    mounted = true;
    return createRoot.apply(client, arguments);
  };

  function isComponent(value) {
    return typeof value === "function" || Boolean(value && value.$$typeof && !React.isValidElement(value));
  }

  window.__coditDefine = function (name, factory) { files[name] = factory; };
  window.__coditStart = function (entry) {
    var exported = requireModule(entry);
    if (mounted) return;
    var shown = exported.default || exported.App ||
      Object.keys(exported).map(function (key) { return exported[key]; }).find(isComponent);
    if (isComponent(shown)) shown = React.createElement(shown);
    if (React.isValidElement(shown)) client.createRoot(document.getElementById("root")).render(shown);
    else console.warn("Nenhum componente para mostrar. Exporte um, por exemplo: export default function App() { ... }");
  };
})();
</script>`;

function moduleScript({ fileName, kind, code }: ReactModule): string {
  const name = JSON.stringify(fileName);
  if (kind === "script") {
    // Sem quebra antes do código: a linha 1 do <script> é a linha 1 do arquivo. No
    // fim, um App declarado sem export também serve de componente inicial.
    const body = `__coditDefine(${name}, function (module, exports, require) {${code}
;if (typeof App !== "undefined" && !exports.App) exports.App = App;
});`;
    return `<script>${escapeClosingTag(prepareScript(body, fileName), "script")}</script>`;
  }
  const value = JSON.stringify(code).replace(/</g, "\\u003c");
  const body =
    kind === "json"
      ? `module.exports = JSON.parse(${value});`
      : `var style = document.createElement("style"); style.textContent = ${value}; document.head.appendChild(style);`;
  return `<script>__coditDefine(${name}, function (module) { ${body} });</script>`;
}

export function buildReactDocument(
  modules: readonly ReactModule[],
  entryFile: string,
  runtime: string,
  runId: string,
): string {
  // `:where` não pesa na cascata: o CSS do aluno sempre vence este visual inicial.
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    ${SANDBOX_CSP_META}
    ${buildSandboxGuestScript(runId)}
    <style>
      :where(body) {
        margin: 0;
        padding: 20px;
        min-height: 100vh;
        box-sizing: border-box;
        background: #0f172a;
        color: #f8fafc;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      :where(section, article, main) {
        max-width: 480px;
        margin: 0 auto;
        padding: 20px;
        border-radius: 14px;
        background: #1e293b;
        border: 1px solid #334155;
      }
      :where(button) {
        margin-top: 10px;
        padding: 8px 14px;
        border: 0;
        border-radius: 8px;
        background: #0891b2;
        color: #ffffff;
        font-weight: 600;
        cursor: pointer;
      }
      :where(button:hover) {
        background: #0e7490;
      }
      :where(input, textarea) {
        padding: 6px 10px;
        border-radius: 6px;
        border: 1px solid #475569;
        background: #0f172a;
        color: #f8fafc;
      }
    </style>
    <script>${runtime}</script>
    ${REACT_LOADER_SCRIPT}
  </head>
  <body>
    <div id="root"></div>
    ${modules.map(moduleScript).join("\n    ")}
    <script>__coditStart(${JSON.stringify(entryFile)});</script>
  </body>
</html>`;
}

/** Documento da prévia de um projeto React, ou o do erro que impediu de montá-la. */
export async function buildReactPreview(
  files: Readonly<Record<string, string>>,
  entryFile: string,
  runId: string,
): Promise<string> {
  const result = await collectReactModules(files, entryFile);
  if (!result.ok)
    return buildSandboxErrorDocument(
      "Erro ao transpilar React JSX",
      result.error,
      runId,
    );
  try {
    return buildReactDocument(
      result.modules,
      entryFile,
      await loadReactRuntime(),
      runId,
    );
  } catch {
    return buildSandboxErrorDocument(
      "Prévia indisponível",
      "não foi possível baixar o React. Verifique sua conexão e execute de novo.",
      runId,
    );
  }
}

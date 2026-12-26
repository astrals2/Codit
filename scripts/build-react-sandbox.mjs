// Junta os arquivos oficiais do React instalado num único script para a prévia do
// Estúdio, em `public/sandbox/react.js`. O iframe isolado só
// aceita código embutido, então o app baixa esse texto e o coloca no documento.
// É a versão de desenvolvimento: a de produção troca as mensagens de erro por
// números ("Minified React error #31"), que não ajudam quem está aprendendo.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const PACKAGE_FILES = {
  react: "react/cjs/react.development.js",
  scheduler: "scheduler/cjs/scheduler.development.js",
  "react-dom": "react-dom/cjs/react-dom.development.js",
  "react-dom/client": "react-dom/cjs/react-dom-client.development.js",
};

/** @param {string} file */
function readPackageFile(file) {
  return readFileSync(join(root, "node_modules", file), "utf8");
}

export function buildReactSandboxRuntime() {
  const factories = Object.entries(PACKAGE_FILES).map(
    ([name, file]) =>
      `${JSON.stringify(name)}: function (module, exports, require, process) {\n${readPackageFile(file)}\n}`,
  );
  const runtime = `window.__coditPackages = {\n${factories.join(",\n")}\n};\n`;
  if (/<\/script|<!--/i.test(runtime)) {
    throw new Error(
      "O React contém um texto que encerraria o <script> da prévia.",
    );
  }
  return runtime;
}

function main() {
  const directory = join(root, "public", "sandbox");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "react.js"), buildReactSandboxRuntime());
  console.log("[build-react-sandbox] public/sandbox/react.js");
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main();
}

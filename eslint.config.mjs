import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["public/sw.js"],
    languageOptions: {
      globals: {
        self: "readonly",
        caches: "readonly",
        fetch: "readonly",
        Request: "readonly",
        Response: "readonly",
        URL: "readonly",
        clients: "readonly",
        console: "readonly",
      },
    },
  },
  {
    files: ["supabase/functions/**/*.ts"],
    languageOptions: {
      globals: {
        Deno: "readonly",
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/logger.ts"],
    rules: {
      "no-console": "error",
    },
  },
  // ARQ-01: aviso para arquivos que passam de 400 linhas de código. Os que já
  // passam são quebrados aos poucos (estúdio e mensagens primeiro).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/supabase/database.types.ts", "src/modules/i18n/dictionaries/**"],
    rules: {
      "max-lines": ["warn", { max: 400, skipBlankLines: true, skipComments: true }],
    },
  },
  globalIgnores([
    ".next/**",
    ".claude/**",
    ".agents/**",
    ".github/skills/**",
    "tmp/**",
    "output/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "blob-report/**",
    "src-tauri/**",
    "android/**",
    "installer/**",
    "docs/.obsidian/**",
    "public/wasm/**",
    // Runtime do Pyodide copiado no prebuild (scripts/copy-pyodide.mjs).
    "public/pyodide/**",
    // React da prévia, montado no prebuild (scripts/build-react-sandbox.mjs).
    "public/sandbox/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;

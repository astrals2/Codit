import type {
  SandboxLanguage,
  SandboxProjectRow,
  SandboxRuntimeTarget,
} from "@/lib/supabase/database.types";

export type LanguageCategory = "web" | "backend" | "systems" | "data";

export type LegacySandboxLanguage =
  | "html_css_js"
  | "python"
  | "javascript"
  | "typescript";

export interface LanguageMeta {
  id: SandboxLanguage;
  label: string;
  shortLabel: string;
  fileName: string;
  category: LanguageCategory;
  accentHex: string;
  badgeBgClass: string;
  badgeTextClass: string;
  badgeBorderClass: string;
  defaultRuntimeTarget: SandboxRuntimeTarget;
  legacyLanguage: LegacySandboxLanguage;
  supportsLivePreview: boolean;
  starterCode: string;
}

export const ORDERED_SANDBOX_LANGUAGES: readonly SandboxLanguage[] = [
  "html_css_js",
  "html",
  "css",
  "javascript",
  "typescript",
  "python",
  "react",
  "nodejs",
  "java",
  "csharp",
  "cpp",
  "go",
  "rust",
  "sql",
  "php",
] as const;

export const CORE_LEGACY_LANGUAGES: readonly LegacySandboxLanguage[] = [
  "html_css_js",
  "python",
  "javascript",
  "typescript",
] as const;

export const LANGUAGE_CATALOG: Record<SandboxLanguage, LanguageMeta> = {
  html_css_js: {
    id: "html_css_js",
    label: "HTML / CSS / JS",
    shortLabel: "WEB",
    fileName: "index.html",
    category: "web",
    accentHex: "#F97316",
    badgeBgClass: "bg-orange-500/15",
    badgeTextClass: "text-orange-800 dark:text-orange-300",
    badgeBorderClass: "border-orange-500/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "html_css_js",
    supportsLivePreview: true,
    starterCode: `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <title>Hello, World!</title>
    <style>
      body { font-family: system-ui, sans-serif; padding: 24px; }
    </style>
  </head>
  <body>
    <h1>Hello, World!</h1>
    <script>
      console.log("Hello, World!");
    </script>
  </body>
</html>`,
  },
  html: {
    id: "html",
    label: "HTML5",
    shortLabel: "HTML",
    fileName: "index.html",
    category: "web",
    accentHex: "#E34F26",
    badgeBgClass: "bg-orange-600/15",
    badgeTextClass: "text-orange-800 dark:text-orange-300",
    badgeBorderClass: "border-orange-600/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "html_css_js",
    supportsLivePreview: true,
    starterCode: `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <title>Hello, World!</title>
  </head>
  <body>
    <h1>Hello, World!</h1>
  </body>
</html>`,
  },
  css: {
    id: "css",
    label: "CSS3",
    shortLabel: "CSS",
    fileName: "styles.css",
    category: "web",
    accentHex: "#1572B6",
    badgeBgClass: "bg-sky-500/15",
    badgeTextClass: "text-sky-800 dark:text-sky-300",
    badgeBorderClass: "border-sky-500/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "html_css_js",
    supportsLivePreview: true,
    starterCode: `h1 {
  font-family: system-ui, sans-serif;
  color: #f97316;
}`,
  },
  javascript: {
    id: "javascript",
    label: "JavaScript",
    shortLabel: "JS",
    fileName: "script.js",
    category: "web",
    accentHex: "#F7DF1E",
    badgeBgClass: "bg-yellow-500/15",
    badgeTextClass: "text-yellow-800 dark:text-yellow-300",
    badgeBorderClass: "border-yellow-500/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "javascript",
    supportsLivePreview: true,
    starterCode: `console.log("Hello, World!");`,
  },
  typescript: {
    id: "typescript",
    label: "TypeScript",
    shortLabel: "TS",
    fileName: "main.ts",
    category: "web",
    accentHex: "#3178C6",
    badgeBgClass: "bg-blue-500/15",
    badgeTextClass: "text-blue-800 dark:text-blue-300",
    badgeBorderClass: "border-blue-500/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "typescript",
    supportsLivePreview: true,
    starterCode: `const message: string = "Hello, World!";
console.log(message);`,
  },
  python: {
    id: "python",
    label: "Python",
    shortLabel: "PY",
    fileName: "main.py",
    category: "data",
    accentHex: "#3776AB",
    badgeBgClass: "bg-sky-600/15",
    badgeTextClass: "text-sky-800 dark:text-sky-300",
    badgeBorderClass: "border-sky-600/35",
    defaultRuntimeTarget: "client_pyodide",
    legacyLanguage: "python",
    supportsLivePreview: false,
    starterCode: `print("Hello, World!")`,
  },
  react: {
    id: "react",
    label: "React",
    shortLabel: "JSX",
    fileName: "App.jsx",
    category: "web",
    accentHex: "#087EA4",
    badgeBgClass: "bg-cyan-500/15",
    badgeTextClass: "text-cyan-700 dark:text-cyan-300",
    badgeBorderClass: "border-cyan-500/35",
    defaultRuntimeTarget: "client_iframe",
    legacyLanguage: "javascript",
    supportsLivePreview: true,
    starterCode: `export function App() {
  return <h1>Hello, World!</h1>;
}`,
  },
  nodejs: {
    id: "nodejs",
    label: "Node.js",
    shortLabel: "NODE",
    fileName: "server.mjs",
    category: "backend",
    accentHex: "#3C873A",
    badgeBgClass: "bg-emerald-500/15",
    badgeTextClass: "text-emerald-700 dark:text-emerald-300",
    badgeBorderClass: "border-emerald-500/35",
    defaultRuntimeTarget: "remote_piston",
    legacyLanguage: "javascript",
    supportsLivePreview: false,
    starterCode: `console.log("Hello, World!");`,
  },
  java: {
    id: "java",
    label: "Java",
    shortLabel: "JAVA",
    fileName: "Main.java",
    category: "backend",
    accentHex: "#EA2D2E",
    badgeBgClass: "bg-red-500/15",
    badgeTextClass: "text-red-600 dark:text-red-300",
    badgeBorderClass: "border-red-500/35",
    defaultRuntimeTarget: "remote_judge0",
    legacyLanguage: "typescript",
    supportsLivePreview: false,
    starterCode: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}`,
  },
  csharp: {
    id: "csharp",
    label: "C#",
    shortLabel: "C#",
    fileName: "Program.cs",
    category: "backend",
    accentHex: "#68217A",
    badgeBgClass: "bg-purple-500/15",
    badgeTextClass: "text-purple-700 dark:text-purple-300",
    badgeBorderClass: "border-purple-500/35",
    defaultRuntimeTarget: "remote_judge0",
    legacyLanguage: "typescript",
    supportsLivePreview: false,
    starterCode: `using System;

class Program
{
    static void Main()
    {
        Console.WriteLine("Hello, World!");
    }
}`,
  },
  cpp: {
    id: "cpp",
    label: "C++",
    shortLabel: "C++",
    fileName: "main.cpp",
    category: "systems",
    accentHex: "#00599C",
    badgeBgClass: "bg-blue-600/15",
    badgeTextClass: "text-blue-700 dark:text-blue-300",
    badgeBorderClass: "border-blue-600/35",
    defaultRuntimeTarget: "remote_judge0",
    legacyLanguage: "typescript",
    supportsLivePreview: false,
    starterCode: `#include <iostream>

int main() {
    std::cout << "Hello, World!" << std::endl;
    return 0;
}`,
  },
  go: {
    id: "go",
    label: "Go",
    shortLabel: "GO",
    fileName: "main.go",
    category: "backend",
    accentHex: "#00ADD8",
    badgeBgClass: "bg-cyan-500/15",
    badgeTextClass: "text-cyan-700 dark:text-cyan-300",
    badgeBorderClass: "border-cyan-500/35",
    defaultRuntimeTarget: "remote_judge0",
    legacyLanguage: "typescript",
    supportsLivePreview: false,
    starterCode: `package main

import "fmt"

func main() {
    fmt.Println("Hello, World!")
}`,
  },
  rust: {
    id: "rust",
    label: "Rust",
    shortLabel: "RS",
    fileName: "main.rs",
    category: "systems",
    accentHex: "#CE422B",
    badgeBgClass: "bg-amber-600/15",
    badgeTextClass: "text-amber-700 dark:text-amber-300",
    badgeBorderClass: "border-amber-600/35",
    defaultRuntimeTarget: "remote_judge0",
    legacyLanguage: "typescript",
    supportsLivePreview: false,
    starterCode: `fn main() {
    println!("Hello, World!");
}`,
  },
  sql: {
    id: "sql",
    label: "SQL",
    shortLabel: "SQL",
    fileName: "query.sql",
    category: "data",
    accentHex: "#336791",
    badgeBgClass: "bg-indigo-500/15",
    badgeTextClass: "text-indigo-700 dark:text-indigo-300",
    badgeBorderClass: "border-indigo-500/35",
    defaultRuntimeTarget: "client_sql_wasm",
    legacyLanguage: "python",
    supportsLivePreview: false,
    starterCode: `SELECT 'Hello, World!' AS message;`,
  },
  php: {
    id: "php",
    label: "PHP",
    shortLabel: "PHP",
    fileName: "index.php",
    category: "backend",
    accentHex: "#777BB4",
    badgeBgClass: "bg-violet-500/15",
    badgeTextClass: "text-violet-700 dark:text-violet-300",
    badgeBorderClass: "border-violet-500/35",
    defaultRuntimeTarget: "remote_piston",
    legacyLanguage: "javascript",
    supportsLivePreview: false,
    starterCode: `<?php
echo "Hello, World!" . PHP_EOL;`,
  },
};

export function isSandboxLanguage(value: string): value is SandboxLanguage {
  return Object.prototype.hasOwnProperty.call(LANGUAGE_CATALOG, value);
}

export function getLanguageMeta(language: string): LanguageMeta {
  if (isSandboxLanguage(language)) {
    return LANGUAGE_CATALOG[language];
  }
  return LANGUAGE_CATALOG.html_css_js;
}

export function isRemoteRuntimeTarget(target: SandboxRuntimeTarget): boolean {
  return target === "remote_judge0" || target === "remote_piston";
}

export function hasConfiguredRunner(language: SandboxLanguage): boolean {
  const meta = getLanguageMeta(language);
  return (
    meta.supportsLivePreview ||
    meta.defaultRuntimeTarget === "client_pyodide" ||
    meta.defaultRuntimeTarget === "client_sql_wasm" ||
    isRemoteRuntimeTarget(meta.defaultRuntimeTarget)
  );
}

export function isCoreLegacyLanguage(
  language: SandboxLanguage,
): language is LegacySandboxLanguage {
  return (CORE_LEGACY_LANGUAGES as readonly string[]).includes(language);
}

export function toLegacySandboxLanguage(
  language: SandboxLanguage,
): LegacySandboxLanguage {
  return getLanguageMeta(language).legacyLanguage;
}

export function isStarterCodeSample(sourceCode: string): boolean {
  const normalized = sourceCode.trim();
  if (!normalized) {
    return true;
  }

  return ORDERED_SANDBOX_LANGUAGES.some(
    (lang) => LANGUAGE_CATALOG[lang].starterCode.trim() === normalized,
  );
}

export interface LanguageBreakdownItem {
  language: SandboxLanguage;
  count: number;
  percent: number;
  meta: LanguageMeta;
}

export function computeLanguageBreakdown(
  projects: readonly Pick<SandboxProjectRow, "primary_language">[],
): LanguageBreakdownItem[] {
  if (projects.length === 0) {
    return [];
  }

  const counts = new Map<SandboxLanguage, number>();
  for (const project of projects) {
    const meta = getLanguageMeta(project.primary_language);
    counts.set(meta.id, (counts.get(meta.id) ?? 0) + 1);
  }

  const total = projects.length;
  return Array.from(counts.entries())
    .sort((a, b) => {
      if (b[1] !== a[1]) {
        return b[1] - a[1];
      }
      return ORDERED_SANDBOX_LANGUAGES.indexOf(a[0]) - ORDERED_SANDBOX_LANGUAGES.indexOf(b[0]);
    })
    .map(([language, count]) => ({
      language,
      count,
      percent: Math.round((count / total) * 1000) / 10,
      meta: LANGUAGE_CATALOG[language],
    }));
}

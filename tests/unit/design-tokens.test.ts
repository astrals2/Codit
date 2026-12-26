import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const STATUS_COLOR = /\b(?:bg|text|border|ring|divide)-(?:red|rose|emerald|green|amber|yellow)-\d+/;

// Aliases legados removidos do @theme: `text-muted` pintava --text-secondary,
// e não --text-muted. Toda cor usa os tokens semânticos var(--*) (DESIGN.md §2).
const LEGACY_ALIASES = [
  "background",
  "foreground",
  "surface",
  "surface-elevated",
  "surface-muted",
  "border",
  "muted",
  "accent",
  "accent-strong",
  "accent-foreground",
  "signal",
];
const LEGACY_PREFIXES =
  "bg|text|border|border-[trblxy]|ring|ring-offset|from|via|to|fill|stroke|divide|outline|decoration|placeholder|caret|shadow|accent";
const LEGACY_CLASS = new RegExp(
  `(?<![\\w\\-\\[/])(?:[a-z\\-]+:)*(?:${LEGACY_PREFIXES})-(?:${LEGACY_ALIASES.join("|")})(?:/\\d+)?(?![\\w\\-])`,
);

// Superfícies sempre escuras (palco de vídeo, bloco de código): paleta fixa por contrato.
const EXEMPT = new Set([
  "src/components/messaging/code-message-block.tsx",
]);

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, acc);
    else if (full.endsWith(".tsx")) acc.push(full);
  }
  return acc;
}

describe("design tokens", () => {
  it("uses --status-* tokens instead of Tailwind red/green/amber classes", () => {
    const offenders: string[] = [];
    for (const base of ["src/components", "src/app"]) {
      for (const file of walk(join(ROOT, base))) {
        const rel = relative(ROOT, file).replaceAll("\\", "/");
        if (EXEMPT.has(rel)) continue;
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          if (STATUS_COLOR.test(line)) offenders.push(`${rel}:${index + 1}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it("não usa os aliases legados (text-muted, bg-surface-muted, bg-accent...)", () => {
    const offenders: string[] = [];
    for (const base of ["src/components", "src/app"]) {
      for (const file of walk(join(ROOT, base))) {
        const rel = relative(ROOT, file).replaceAll("\\", "/");
        const lines = readFileSync(file, "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          if (LEGACY_CLASS.test(line)) offenders.push(`${rel}:${index + 1}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it("o @theme não registra mais os aliases legados", () => {
    const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
    for (const alias of LEGACY_ALIASES) {
      expect(css).not.toMatch(new RegExp(`--color-${alias}:`));
    }
  });
});

describe("contraste das cores (WCAG AA, 4.5:1)", () => {
  const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
  const themes = ["ocean_circuit", "amber_terminal", "forest_syntax", "nordic_frost", "mono_graphite"];

  function block(selector: string): Record<string, string> {
    const start = css.indexOf(`\n${selector} {`);
    if (start < 0) throw new Error(`Bloco não encontrado: ${selector}`);
    const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  }

  function tokens(theme: string | null, mode: "dark" | "light"): Record<string, string> {
    return {
      ...block(":root"),
      ...(mode === "light" ? block(':root[data-color-mode="light"]') : {}),
      ...(theme ? block(`:root[data-ui-theme="${theme}"]`) : {}),
      ...(theme && mode === "light" ? block(`:root[data-ui-theme="${theme}"][data-color-mode="light"]`) : {}),
    };
  }

  function luminance(hex: string): number {
    const channels = [1, 3, 5].map((at) => {
      const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  }

  function contrast(vars: Record<string, string>, text: string, background: string): number {
    const resolve = (name: string): string => {
      const value = vars[name] ?? "";
      const reference = /^var\((--[\w-]+)\)$/.exec(value);
      return reference ? resolve(reference[1]!) : value;
    };
    const [a, b] = [luminance(resolve(text)), luminance(resolve(background))].sort((x, y) => y - x);
    return (a! + 0.05) / (b! + 0.05);
  }

  const cases = [null, ...themes].flatMap((theme) =>
    (["dark", "light"] as const).map((mode) => [theme ?? "padrão", mode, tokens(theme, mode)] as const),
  );

  it.each(cases)("código legível no fundo escuro: tema %s, modo %s", (_theme, _mode, page) => {
    const surface = { ...page, ...block(".codit-code-surface") };
    for (const text of [
      "--text-primary",
      "--text-secondary",
      "--text-muted",
      "--accent-primary",
      "--status-success",
      "--status-error",
      "--status-warning",
      "--status-voice",
    ]) {
      expect(contrast(surface, text, "--bg-code"), text).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(surface, "--accent-primary-fg", "--accent-primary")).toBeGreaterThanOrEqual(4.5);
  });

  it.each(cases)("botões legíveis: tema %s, modo %s", (_theme, _mode, page) => {
    expect(contrast(page, "--accent-primary-fg", "--accent-primary")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(page, "--status-voice-fg", "--status-voice")).toBeGreaterThanOrEqual(4.5);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

const AXE_SOURCE = readFileSync(
  path.resolve(process.cwd(), "node_modules/axe-core/axe.min.js"),
  "utf8",
);

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: unknown[] }>;
}

/**
 * A11Y-02: roda o axe-core na página e falha com violações graves ou críticas.
 * Regras de contraste ficam de fora porque o tema muda por preferência do sistema
 * e já têm teste próprio (lesson-editor-visible.spec.ts).
 */
export async function expectNoSeriousA11yViolations(
  page: Page,
  options: { exclude?: string[] } = {},
): Promise<void> {
  // `addScriptTag` seria um script inline, que a CSP estrita de produção bloqueia.
  await page.evaluate(AXE_SOURCE);
  const violations = await page.evaluate(async (exclude) => {
    const axe = (window as unknown as {
      axe: {
        run: (
          context: unknown,
          config: unknown,
        ) => Promise<{ violations: AxeViolation[] }>;
      };
    }).axe;
    const result = await axe.run(
      { exclude: exclude.map((selector) => [selector]) },
      {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
        rules: { "color-contrast": { enabled: false } },
      },
    );
    return result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 3).map((node) => ({ target: node.target })),
    }));
  }, options.exclude ?? []);

  // AXE_ALL_IMPACTS=1 inclui moderadas e leves, útil para varrer a página localmente.
  const blocking = process.env.AXE_ALL_IMPACTS
    ? ["minor", "moderate", "serious", "critical"]
    : ["serious", "critical"];
  const serious = violations.filter((violation) => blocking.includes(violation.impact ?? ""));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

import { test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";

const PUBLIC_PAGES = [
  "/",
  "/trilhas",
  "/trilhas/licao?slug=variaveis-e-saudacao",
  "/demo",
  "/projetos",
  "/turmas",
  "/auth",
  "/privacidade",
  "/termos",
  "/certificado",
  "/comunidade",
  "/pagina-que-nao-existe",
] as const;

const VIEWPORTS = [
  { name: "computador", width: 1280, height: 800 },
  { name: "celular", width: 390, height: 844 },
] as const;

for (const viewport of VIEWPORTS) for (const path of PUBLIC_PAGES) {
  test(`sem violações graves de acessibilidade em ${path} (${viewport.name})`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expectNoSeriousA11yViolations(page);
  });
}

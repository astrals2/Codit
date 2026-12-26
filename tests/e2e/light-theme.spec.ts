import { expect, test } from "@playwright/test";
import { findLowContrastText } from "./helpers/contrast";
import { withStudent } from "./helpers/student";
import { StudioDriver } from "./helpers/studio";

test.use({ colorScheme: "light" });

test.describe("Tema claro", () => {
  test("sem preferência salva, a página já nasce no tema do sistema", async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: "light", javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(248, 248, 246)");
    await context.close();
  });

  test("os textos continuam legíveis com o vidro ligado", async ({ page }) => {
    await withStudent(page, async () => {
      await page.goto("/trilhas/licao?slug=variaveis-e-saudacao");
      await expect(page.getByRole("button", { name: "Executar testes" })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(await findLowContrastText(page, page.locator("body"))).toEqual([]);

      await StudioDriver.open(page);
      const studio = page.getByRole("dialog", { name: "Novo mini-projeto" });
      // "networkidle" não serve aqui: os `blob:` da prévia ficam sem fim para o Playwright.
      await expect(studio.locator(".cm-content:visible").first()).toContainText("<!doctype html>", {
        ignoreCase: true,
      });
      await expect(async () => {
        expect(await findLowContrastText(page, studio)).toEqual([]);
      }).toPass({ timeout: 15_000 });
    });
  });
});

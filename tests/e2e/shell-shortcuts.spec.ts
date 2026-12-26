import { expect, test } from "@playwright/test";

// PERF-01: a paleta e a ajuda de atalhos carregam sob demanda; os atalhos
// globais continuam funcionando antes de qualquer clique.
test("Ctrl+K abre a paleta e ? abre a ajuda de atalhos", async ({ page }) => {
  await page.goto("/trilhas");
  await page.waitForLoadState("networkidle");

  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox").or(page.getByPlaceholder(/Buscar/)).first();
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();

  await page.locator("body").click({ position: { x: 5, y: 400 } });
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: /atalhos/i })).toBeVisible();
});

test("no computador, a barra lateral não cobre as faixas de aviso", async ({
  page,
  context,
}) => {
  await page.goto("/trilhas");
  await page.waitForLoadState("networkidle");
  await context.setOffline(true);
  const banner = page
    .getByRole("status")
    .filter({ hasText: "sem conexão com a internet" });
  await expect(banner).toBeVisible();

  const sidebar = await page.locator("aside").first().boundingBox();
  const strip = await banner.boundingBox();
  expect(strip!.x).toBeGreaterThanOrEqual(sidebar!.x + sidebar!.width);
});

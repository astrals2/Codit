import { expect, test } from "@playwright/test";

test("tocar em Rodar antes de a página carregar por completo funciona uma vez só", async ({ page }) => {
  // Os arquivos do aplicativo demoram: a tela já aparece, mas nenhum botão responde ainda.
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/_next\/static\/chunks\/.+\.js/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/demo", { waitUntil: "commit" });
  const hint = page.getByRole("button", { name: "Ver uma pista" });
  const example = page.getByRole("group", { name: "Exemplos" }).getByRole("button", { name: "Média das notas" });

  // Vale o último toque, e o botão mostra que ouviu.
  await hint.click();
  await expect(hint).toHaveAttribute("data-tap-queued", "");
  await example.click();
  await expect(example).toHaveAttribute("data-tap-queued", "");
  await expect(hint).not.toHaveAttribute("data-tap-queued", "");

  release();
  await expect(example).toHaveAttribute("aria-pressed", "true");
  await expect(example).not.toHaveAttribute("data-tap-queued", "");
  await expect(page.getByRole("button", { name: "Ver uma pista" })).toBeVisible();

  // Depois de carregada, cada toque conta uma vez só.
  const run = page.getByRole("button", { name: "Rodar", exact: true });
  const clicks = await run.evaluateHandle((button) => {
    const seen = { total: 0 };
    button.addEventListener("click", () => (seen.total += 1));
    return seen;
  });
  await run.click();
  await expect(page.locator("pre")).toContainText("Média", { timeout: 30_000 });
  expect(await clicks.evaluate((seen) => seen.total)).toBe(1);
});

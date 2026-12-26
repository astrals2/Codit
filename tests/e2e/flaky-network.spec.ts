import { expect, test, type Page } from "@playwright/test";

// Sem o Service Worker, que buscaria os arquivos por fora do bloqueio abaixo.
test.use({ serviceWorkers: "block" });

async function blockChunks(
  page: Page,
  shouldBlock: (url: URL) => boolean = (url) =>
    url.pathname.startsWith("/_next/static/chunks/"),
) {
  let blocked = true;
  await page.route(shouldBlock, (route) =>
    blocked ? route.abort("connectionfailed") : route.continue(),
  );
  return () => {
    blocked = false;
  };
}

test("uma parte que não baixa não derruba o aplicativo e aparece quando a rede volta", async ({
  page,
}) => {
  await page.goto("/trilhas");
  await page.waitForLoadState("networkidle");
  const unblock = await blockChunks(page);

  const failed = page.waitForEvent("requestfailed");
  await page.keyboard.press("Control+k");
  await failed;
  await page.waitForTimeout(1_500);
  await expect(page.locator("aside").first()).toBeVisible();

  unblock();
  await expect(page.getByPlaceholder(/Buscar/).first()).toBeVisible();
});

test("a página que não baixa explica o motivo e volta ao recarregar", async ({
  page,
  request,
}) => {
  const chunksOf = async (path: string) =>
    new Set(
      (await (await request.get(path)).text()).match(
        /\/_next\/static\/chunks\/[^"\\]+\.js/g,
      ),
    );
  const current = await chunksOf("/trilhas");
  const onlyInTarget = [...(await chunksOf("/comunidade"))].filter(
    (chunk) => !current.has(chunk),
  );
  expect(onlyInTarget.length).toBeGreaterThan(0);

  // Desde o começo: o Next adianta o download das páginas com link visível.
  const unblock = await blockChunks(page, (url) =>
    onlyInTarget.includes(url.pathname),
  );
  await page.goto("/trilhas");
  await page.waitForLoadState("networkidle");

  await page.locator("aside").getByRole("link", { name: "Comunidade" }).click();
  const reload = page.getByRole("button", { name: "Recarregar a página" });
  await expect(reload).toBeVisible();
  await expect(page.getByText(/Failed to load/)).toHaveCount(0);
  await expect(page.locator("aside").first()).toBeVisible();

  unblock();
  await reload.click();
  await expect(page).toHaveURL(/\/comunidade/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Comunidade" }),
  ).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { findLowContrastText } from "./helpers/contrast";

for (const colorScheme of ["light", "dark"] as const) {
  test(`barras do celular continuam legíveis sobre qualquer conteúdo (${colorScheme})`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      locale: "pt-BR",
      colorScheme,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    // Metade preta e metade branca: o vidro passa por cima dos dois extremos.
    await page.goto("/demo");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      const stripes = document.createElement("div");
      stripes.style.cssText =
        "height:3000px;background:repeating-linear-gradient(#000 0 600px,#fff 600px 1200px)";
      document.querySelector("main")!.prepend(stripes);
    });
    for (const top of [300, 900]) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top);
      for (const bar of [page.locator("nav.codit-vt-bottombar"), page.locator("header.codit-vt-topbar")]) {
        await expect(bar).toBeVisible();
        expect(await findLowContrastText(page, bar), `rolagem ${top}`).toEqual([]);
      }
    }
    await context.close();
  });
}

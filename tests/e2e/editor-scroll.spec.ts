import { devices, expect, test, type Page } from "@playwright/test";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

/** Escreve um arquivo maior que a tela e o percorre como a pessoa faria, sem tocar no cursor. */
async function expectLongFileScrolls(page: Page, touch: boolean) {
  const editor = page.locator(".cm-content").first();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(
    ["// primeira linha", ...Array.from({ length: 60 }, (_, i) => `// ${i}`), "// ultima linha"].join("\n"),
  );
  const first = editor.getByText("// primeira linha");
  const last = editor.getByText("// ultima linha");
  await expect(last).toBeInViewport();

  const session = touch ? await page.context().newCDPSession(page) : null;
  const scroll = async (distance: number) => {
    const box = (await page.locator(".cm-editor").first().boundingBox())!;
    const height = page.viewportSize()!.height;
    // Um ponto do editor que esteja na tela.
    const top = Math.max(box.y, 80);
    const bottom = Math.min(box.y + box.height, height - 120);
    const point = { x: box.x + box.width / 2, y: (top + bottom) / 2 };
    if (session) {
      const direction = Math.sign(distance);
      const send = (type: string, y?: number) =>
        session.send("Input.dispatchTouchEvent", {
          type: type as "touchStart",
          touchPoints: y === undefined ? [] : [{ x: point.x, y }],
        });
      await send("touchStart", point.y + direction * 80);
      for (let step = 1; step <= 8; step += 1) {
        await send("touchMove", point.y + direction * (80 - step * 20));
      }
      await send("touchEnd");
    } else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.wheel(0, distance);
    }
  };
  await expect(async () => {
    await scroll(-1500);
    await expect(first).toBeInViewport({ timeout: 300 });
  }).toPass({ timeout: 20_000 });
  await expect(async () => {
    await scroll(1500);
    await expect(last).toBeInViewport({ timeout: 300 });
  }).toPass({ timeout: 20_000 });
}

const phone = devices["Pixel 7"];
const screens = [
  { name: "computador", touch: false, use: { viewport: { width: 1366, height: 768 } } },
  {
    name: "celular",
    touch: true,
    use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: phone.userAgent },
  },
];

for (const { name, touch, use } of screens) {
  test.describe(`arquivo longo no ${name}`, () => {
    test.use({ ...use, locale: "pt-BR" });

    test("rola na demonstração e na lição", async ({ page }) => {
      await page.goto("/demo");
      await expect(page.locator(".cm-content").first()).toBeVisible({ timeout: 20_000 });
      await expectLongFileScrolls(page, touch);
      await page.goto("/trilhas/licao?slug=variaveis-e-saudacao");
      await expect(page.locator(".cm-content").first()).toBeVisible({ timeout: 20_000 });
      await expectLongFileScrolls(page, touch);
    });

    test("rola na IDE de projetos", async ({ page }) => {
      const admin = createServiceRoleClient();
      const user = makeUniqueUser("rola");
      const createdIds: string[] = [];
      try {
        await signUpViaUi(page, user);
        createdIds.push((await findUserIdByEmail(admin, user.email))!);
        await page.goto("/projetos");
        await page.getByRole("button", { name: "Novo projeto" }).first().click();
        await page.getByRole("button", { name: "HTML / CSS / JS" }).click();
        await expectLongFileScrolls(page, touch);
      } finally {
        await cleanupUsersByIds(admin, createdIds);
      }
    });
  });
}

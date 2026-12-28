import { chromium, expect, test, type Page } from "@playwright/test";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const zoomLabel = (page: Page) => page.getByRole("button", { name: /Voltar a tela ao tamanho normal/ });

test("quem assiste aproxima a tela compartilhada por botão, teclado, roda e pinça", async ({
  baseURL,
  launchOptions,
}) => {
  test.setTimeout(90_000);
  const browser = await chromium.launch({
    ...launchOptions,
    args: [
      ...(launchOptions.args ?? []),
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const admin = createServiceRoleClient();
  const createdIds: string[] = [];
  const presenter = makeUniqueUser("mostra");
  const viewer = makeUniqueUser("assiste");
  const options = { baseURL: baseURL!, locale: "pt-BR", permissions: ["microphone", "camera"] };
  const pageA = await (await browser.newContext(options)).newPage();
  const pageB = await (
    await browser.newContext({ ...options, viewport: { width: 390, height: 844 }, hasTouch: true })
  ).newPage();
  for (const page of [pageA, pageB]) page.setDefaultTimeout(15_000);

  try {
    await signUpViaUi(pageA, presenter);
    await signUpViaUi(pageB, viewer);
    for (const user of [presenter, viewer]) {
      createdIds.push((await findUserIdByEmail(admin, user.email))!);
    }
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);
    await Promise.all([pageA.goto("/mensagens"), pageB.goto("/mensagens")]);
    await pageA.getByRole("button", { name: /Enviar mensagem|Nova mensagem/i }).first().click();
    await pageA.getByPlaceholder("Filtrar amigos por @usuário ou nome...").fill(viewer.username);
    await pageA.getByRole("button", { name: new RegExp(viewer.username, "i") }).first().click();
    await pageA.getByRole("button", { name: "Iniciar chamada de voz" }).first().click();
    await pageB.getByRole("button", { name: "Atender", exact: true }).click({ timeout: 20_000 });
    await pageA.getByRole("button", { name: "Compartilhar tela" }).first().click();

    const frame = pageB.getByRole("group", { name: /^Tela de .+ Use \+ e -/ });
    await expect(frame).toBeVisible({ timeout: 25_000 });
    await expect
      .poll(() => frame.locator("video").evaluate((v) => (v as HTMLVideoElement).videoHeight), {
        timeout: 25_000,
      })
      .toBeGreaterThan(100);
    const reset = zoomLabel(pageB);
    await expect(reset).toHaveText("100%");

    await pageB.getByRole("button", { name: "Aumentar a tela" }).click();
    await expect(reset).toHaveText("150%");
    await reset.click();
    await expect(reset).toHaveText("100%");

    await frame.focus();
    await pageB.keyboard.press("+");
    await pageB.keyboard.press("+");
    await expect(reset).toHaveText("225%");
    const picture = frame.locator("> div");
    const place = async () => (await picture.boundingBox())!;
    const before = await place();
    await pageB.keyboard.press("ArrowRight");
    await expect.poll(async () => (await place()).x).toBeLessThan(before.x);
    await pageB.keyboard.press("0");
    await expect(reset).toHaveText("100%");

    const box = (await frame.boundingBox())!;
    await pageB.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await pageB.keyboard.down("Control");
    await pageB.mouse.wheel(0, -120);
    await pageB.keyboard.up("Control");
    await expect(reset).not.toHaveText("100%");
    expect(await pageB.evaluate(() => window.visualViewport!.scale)).toBe(1);
    await reset.click();

    // Pinça de verdade, com dois dedos se afastando.
    const touch = await pageB.context().newCDPSession(pageB);
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const fingers = (gap: number) => [
      { x: middle.x - gap, y: middle.y, id: 0 },
      { x: middle.x + gap, y: middle.y, id: 1 },
    ];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(30) });
    for (const gap of [40, 50, 60, 70, 80, 90]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(gap) });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect
      .poll(async () => Number.parseInt((await reset.textContent())!, 10))
      .toBeGreaterThan(200);
    // A imagem aproximada não passa da moldura.
    const zoomed = await place();
    expect(zoomed.x).toBeLessThanOrEqual(box.x + 1);
    expect(zoomed.x + zoomed.width).toBeGreaterThanOrEqual(box.x + box.width - 1);

    // Em tela cheia os controles continuam à mão.
    await pageB.getByRole("button", { name: "Tela cheia", exact: true }).click();
    await expect(pageB.getByRole("button", { name: "Sair", exact: true })).toBeVisible();
    await pageB.getByRole("button", { name: "Aumentar a tela" }).click();
    await expect(reset).toHaveText("150%");
    await pageB.getByRole("button", { name: "Sair", exact: true }).click();
    await expect(pageB.getByRole("button", { name: "Tela cheia", exact: true })).toBeVisible();

    // A janela flutuante acompanha a apresentação e fecha com ela, sem ficar preta na tela.
    const floating = () => pageB.evaluate(() => document.pictureInPictureElement !== null);
    await pageB.getByRole("button", { name: "Janela flutuante" }).click();
    await expect.poll(floating).toBe(true);
    await pageA.getByRole("button", { name: /Parar (de compartilhar|tela|compartilhamento)/i }).first().click();
    await expect(frame).toHaveCount(0);
    await expect.poll(floating).toBe(false);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await browser.close();
  }
});

import { chromium, expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

test("testa a câmera antes da chamada: só abre pelo botão, troca e desliga de verdade", async ({
  baseURL,
  launchOptions,
}) => {
  test.setTimeout(60_000);
  const browser = await chromium.launch({
    ...launchOptions,
    args: [
      ...(launchOptions.args ?? []),
      "--use-fake-device-for-media-stream=device-count=2",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("camera");
  const createdIds: string[] = [];
  const page = await (
    await browser.newContext({ baseURL: baseURL!, locale: "pt-BR", permissions: ["camera"] })
  ).newPage();
  // Registra toda faixa aberta para provar que nada fica ligado depois.
  await page.addInitScript(() => {
    const opened: MediaStreamTrack[] = [];
    (window as unknown as { openedTracks: MediaStreamTrack[] }).openedTracks = opened;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      opened.push(...stream.getTracks());
      return stream;
    };
  });
  const tracks = () =>
    page.evaluate(() =>
      (window as unknown as { openedTracks: MediaStreamTrack[] }).openedTracks.map((track) => ({
        label: track.label,
        live: track.readyState === "live",
      })),
    );

  try {
    await signUpViaUi(page, user);
    const id = await findUserIdByEmail(admin, user.email);
    if (id) createdIds.push(id);

    await page.goto("/conta#voice");
    const start = page.getByRole("button", { name: "Testar câmera" });
    await expect(start).toBeVisible();
    expect(await tracks()).toEqual([]);

    await start.click();
    const video = page.getByLabel("Prévia da sua câmera");
    await expect(page.getByRole("button", { name: "Desligar prévia" })).toBeVisible();
    await expect
      .poll(() => video.evaluate((node) => (node as HTMLVideoElement).videoWidth))
      .toBeGreaterThan(0);
    await expectNoSeriousA11yViolations(page);

    const select = page.getByRole("combobox", { name: "Câmera", exact: true });
    const second = await select.locator("option", { hasText: "fake_device_1" }).getAttribute("value");
    await select.selectOption(second!);
    await expect
      .poll(async () => (await tracks()).filter((track) => track.live).map((track) => track.label))
      .toEqual([expect.stringContaining("fake_device_1")]);

    await page.getByRole("button", { name: "Desligar prévia" }).click();
    expect((await tracks()).some((track) => track.live)).toBe(false);

    // A escolha fica guardada; sair da tela com a prévia aberta também desliga.
    await start.click();
    await expect.poll(async () => (await tracks()).at(-1)?.live).toBe(true);
    expect((await tracks()).at(-1)?.label).toContain("fake_device_1");
    await page.getByRole("link", { name: "Trilhas" }).first().click();
    await expect(page).toHaveURL(/\/trilhas/);
    await expect.poll(async () => (await tracks()).some((track) => track.live)).toBe(false);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await browser.close();
  }
});

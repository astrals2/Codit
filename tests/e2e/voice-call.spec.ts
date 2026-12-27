import { chromium, expect, test, type Page } from "@playwright/test";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

/** Quadros de vídeo chegando de verdade, não só a chamada aberta na tela. */
async function expectMovingVideo(page: Page, minHeight: number) {
  await expect
    .poll(
      () =>
        page.evaluate((min) => {
          const videos = [...document.querySelectorAll("video")];
          return videos.some((video) => video.videoHeight >= min && video.currentTime > 0.5);
        }, minHeight),
      { timeout: 25_000 },
    )
    .toBe(true);
}

const smallestVideoHeight = (page: Page) =>
  page.evaluate(() =>
    Math.min(...[...document.querySelectorAll("video")].map((v) => v.videoHeight).filter(Boolean)),
  );

test("duas contas se ligam, trocam câmera e veem a qualidade da conexão", async ({
  baseURL,
  launchOptions,
}) => {
  test.setTimeout(90_000);
  const browser = await chromium.launch({
    ...launchOptions,
    args: [
      ...(launchOptions.args ?? []),
      "--use-fake-device-for-media-stream=device-count=2",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const admin = createServiceRoleClient();
  const createdIds: string[] = [];
  const caller = makeUniqueUser("liga");
  const callee = makeUniqueUser("atende");
  const contextOptions = {
    baseURL: baseURL!,
    locale: "pt-BR",
    permissions: ["microphone", "camera", "clipboard-read", "clipboard-write"],
  };
  const pageA = await (await browser.newContext(contextOptions)).newPage();
  const pageB = await (await browser.newContext(contextOptions)).newPage();
  for (const page of [pageA, pageB]) page.setDefaultTimeout(15_000);
  // O recurso fica desligado por padrão; aqui só quem liga usa o ajuste novo.
  await pageA.addInitScript(() =>
    window.localStorage.setItem("codit.features", "adaptiveCallQuality"),
  );

  try {
    await Promise.all([signUpViaUi(pageA, caller), signUpViaUi(pageB, callee)]);
    for (const user of [caller, callee]) {
      const id = await findUserIdByEmail(admin, user.email);
      expect(id).not.toBeNull();
      createdIds.push(id!);
    }
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);

    await Promise.all([pageA.goto("/mensagens"), pageB.goto("/mensagens")]);
    await pageA.getByRole("button", { name: /Enviar mensagem|Nova mensagem/i }).first().click();
    await pageA.getByPlaceholder("Filtrar amigos por @usuário ou nome...").fill(callee.username);
    await pageA.getByRole("button", { name: new RegExp(callee.username, "i") }).first().click();
    await pageA.locator("#codit-message-composer").fill("Vou te ligar");
    await pageA.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(pageA.getByText("Vou te ligar").first()).toBeVisible();

    await pageA.getByRole("button", { name: "Iniciar chamada de voz" }).first().click();
    await pageB.getByRole("button", { name: "Atender", exact: true }).click({ timeout: 20_000 });

    const qualityA = pageA.getByRole("button", { name: /^Conexão .+ Diagnóstico da conexão$/ });
    await expect(qualityA).toBeVisible({ timeout: 30_000 });

    await pageB.getByRole("button", { name: "Ligar vídeo" }).first().click();
    await expectMovingVideo(pageA, 100);
    await pageA.getByRole("button", { name: "Ligar vídeo" }).first().click();
    await expectMovingVideo(pageB, 100);

    // Troca de câmera no meio da chamada, ida e volta. A segunda câmera falsa do Chromium
    // não transmite por WebRTC (nem fora do Codit): o vídeo do amigo é conferido na volta.
    const cameraInUse = () =>
      pageA.evaluate(() => {
        for (const video of document.querySelectorAll("video")) {
          const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
          if (track?.label.startsWith("fake_device")) return track.label;
        }
        return null;
      });
    await expect.poll(cameraInUse).toMatch(/fake_device_0/);
    await pageA
      .getByRole("button", { name: "Trocar microfone, saída de áudio ou câmera" })
      .first()
      .click();
    const cameras = pageA.getByRole("group", { name: "Câmera", exact: true });
    await cameras.getByRole("button", { name: /fake_device_1/ }).click();
    await expect.poll(cameraInUse).toMatch(/fake_device_1/);
    await cameras.getByRole("button", { name: /fake_device_0/ }).click();
    await expect.poll(cameraInUse).toMatch(/fake_device_0/);
    await expectMovingVideo(pageB, 100);
    await pageA
      .getByRole("button", { name: "Trocar microfone, saída de áudio ou câmera" })
      .first()
      .click();

    await qualityA.click();
    const panel = pageA.getByRole("region", { name: "Diagnóstico técnico da chamada" });
    await expect(panel.getByText("Câmera enviada")).toBeVisible({ timeout: 15_000 });
    // O vídeo começa pequeno e cresce conforme o navegador mede a rede.
    await expect.poll(() => smallestVideoHeight(pageB), { timeout: 30_000 }).toBeGreaterThan(360);
    await panel.getByText("Econômica", { exact: true }).click();
    // O Econômico limita a câmera a 360 linhas: a outra pessoa passa a receber menor.
    await expect
      .poll(() => smallestVideoHeight(pageB), { timeout: 20_000 })
      .toBeLessThanOrEqual(360);

    await panel.getByRole("button", { name: "Copiar diagnóstico" }).click();
    const exported = await pageA.evaluate(() => navigator.clipboard.readText());
    expect(exported).toContain('"preset": "saver"');
    expect(exported).not.toContain(callee.username);
    expect(exported).not.toMatch(/\d+\.\d+\.\d+\.\d+/);

    // Sem a flag, quem atendeu vê o diagnóstico, mas não a escolha de qualidade.
    await pageB.getByRole("button", { name: /Diagnóstico da conexão$/ }).click();
    await expect(pageB.getByText("Conexão da chamada")).toBeVisible();
    await expect(pageB.getByText("Qualidade do seu vídeo")).toHaveCount(0);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await browser.close();
  }
});

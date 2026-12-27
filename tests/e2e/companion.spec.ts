import { chromium, expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

interface Probe {
  peers: RTCPeerConnection[];
  captured: MediaStreamTrack[];
}
type ProbeWindow = Window & { __probe: Probe };

/** Guarda as capturas e conexões da página para conferir o que está ligado de verdade. */
function installProbe() {
  window.localStorage.setItem("codit.features", "coditConnect");
  const probe: Probe = { peers: [], captured: [] };
  (window as unknown as ProbeWindow).__probe = probe;
  const Native = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Native {
    constructor(config?: RTCConfiguration) {
      super(config);
      probe.peers.push(this);
    }
  };
  const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await capture(constraints);
    probe.captured.push(...stream.getTracks());
    return stream;
  };
}

const liveCaptures = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as ProbeWindow).__probe.captured
      .filter((track) => track.readyState === "live")
      .map((track) => track.kind)
      .sort(),
  );

/** O que chegou pela rede em um intervalo: som ouvido e quadros decodificados. */
async function received(page: Page, ms = 2_000) {
  const read = () =>
    page.evaluate(async () => {
      const total = { energy: 0, frames: 0 };
      for (const peer of (window as unknown as ProbeWindow).__probe.peers) {
        if (peer.connectionState !== "connected") continue;
        for (const report of (await peer.getStats()).values()) {
          if (report.type !== "inbound-rtp") continue;
          total.energy += report.totalAudioEnergy ?? 0;
          total.frames += report.framesDecoded ?? 0;
        }
      }
      return total;
    });
  const before = await read();
  await page.waitForTimeout(ms);
  const after = await read();
  return { energy: after.energy - before.energy, frames: after.frames - before.frames };
}

test("o celular vira câmera e microfone da chamada sem entrar como outra pessoa", async ({
  baseURL,
  launchOptions,
}) => {
  test.setTimeout(150_000);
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
  const owner = makeUniqueUser("mesa");
  const friend = makeUniqueUser("amigo");
  const options = {
    baseURL: baseURL!,
    locale: "pt-BR",
    permissions: ["microphone", "camera"],
  };
  const deskContext = await browser.newContext(options);
  const friendContext = await browser.newContext(options);
  await Promise.all([deskContext, friendContext].map((item) => item.addInitScript(installProbe)));
  const desk = await deskContext.newPage();
  const other = await friendContext.newPage();
  for (const page of [desk, other]) page.setDefaultTimeout(15_000);

  try {
    await Promise.all([signUpViaUi(desk, owner), signUpViaUi(other, friend)]);
    for (const user of [owner, friend]) {
      const id = await findUserIdByEmail(admin, user.email);
      expect(id).not.toBeNull();
      createdIds.push(id!);
    }
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);

    await Promise.all([desk.goto("/mensagens"), other.goto("/mensagens")]);
    await desk.getByRole("button", { name: /Enviar mensagem|Nova mensagem/i }).first().click();
    await desk.getByPlaceholder("Filtrar amigos por @usuário ou nome...").fill(friend.username);
    await desk.getByRole("button", { name: new RegExp(friend.username, "i") }).first().click();
    await desk.locator("#codit-message-composer").fill("Vou te ligar");
    await desk.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(desk.getByText("Vou te ligar").first()).toBeVisible();
    await desk.getByRole("button", { name: "Iniciar chamada de voz" }).first().click();
    await other.getByRole("button", { name: "Atender", exact: true }).click({ timeout: 20_000 });
    await expect.poll(async () => (await received(other, 1_000)).energy).toBeGreaterThan(0);

    // --- Código: a outra conta não consegue usar, a mesma conta consegue uma vez.
    await desk.getByRole("button", { name: "Trocar microfone, saída de áudio ou câmera" }).click();
    const created = desk.waitForResponse(/rpc\/create_companion_session/);
    await desk.getByRole("button", { name: "Conectar celular ou tablet" }).click();
    const [{ token, code }] = (await (await created).json()) as [{ token: string; code: string }];
    const dialog = desk.getByRole("dialog");
    await expect(dialog.getByRole("img", { name: /Código QR/ })).toBeVisible();
    await expect(dialog.getByText(`${code.slice(0, 4)}-${code.slice(4)}`)).toBeVisible();

    await expectNoSeriousA11yViolations(desk);

    const intruder = await friendContext.newPage();
    await intruder.goto("/conectar");
    await intruder.getByLabel("Código que aparece no computador").fill(code);
    await intruder.getByRole("button", { name: "Conectar", exact: true }).click();
    await expect(intruder.getByRole("alert").filter({ hasText: "outra conta" })).toBeVisible();
    await intruder.close();

    // --- Celular: mesma conta em outro aparelho, pelo link do QR.
    const phoneContext = await browser.newContext({
      ...options,
      viewport: { width: 390, height: 844 },
      storageState: await deskContext.storageState(),
    });
    await phoneContext.addInitScript(installProbe);
    const phone = await phoneContext.newPage();
    phone.setDefaultTimeout(15_000);
    await phone.goto(`/conectar#t=${token}`);
    await expect(phone.getByText("Código lido. Falta só confirmar.")).toBeVisible();
    expect(phone.url()).not.toContain(token);
    await phone.getByRole("button", { name: "Conectar", exact: true }).click();
    await expect(phone.getByText(/Agora escolha Permitir no computador/)).toBeVisible();
    // A prévia funciona antes da permissão, sem nada sair do aparelho.
    await phone.getByRole("button", { name: "Ligar câmera" }).click();
    await expect(phone.getByText(/Nada sai deste aparelho/)).toBeVisible();

    await expect(dialog.getByText("Este aparelho é seu?")).toBeVisible();
    await dialog.getByRole("button", { name: "Permitir" }).click();
    await expect(phone.getByText("Conectado ao computador.")).toBeVisible({ timeout: 25_000 });
    await expect(dialog).toHaveCount(0);

    // --- A câmera do celular chega ao amigo; a do computador nunca abriu.
    await expect(phone.getByText("Sua câmera está na chamada.")).toBeVisible();
    await expect.poll(async () => (await received(other)).frames, { timeout: 25_000 }).toBeGreaterThan(5);
    expect(await liveCaptures(desk)).toEqual(["audio"]);

    // --- Microfone: assume o do celular e solta o do computador.
    await phone.getByRole("button", { name: "Ligar microfone" }).click();
    await expect(phone.getByText("Sua câmera e seu microfone estão na chamada.")).toBeVisible();
    await expect.poll(() => liveCaptures(desk)).toEqual([]);
    await expect.poll(async () => (await received(other)).energy, { timeout: 20_000 }).toBeGreaterThan(0);

    const controls = desk.getByRole("toolbar", { name: "Controles da chamada" });
    await controls.getByRole("button", { name: "Silenciar microfone" }).click();
    await expect(phone.getByText("Você está no mudo pelo computador.")).toBeVisible();
    await desk.waitForTimeout(1_000);
    expect((await received(other)).energy).toBe(0);
    await controls.getByRole("button", { name: "Ativar microfone" }).click();
    await expect.poll(async () => (await received(other)).energy).toBeGreaterThan(0);

    await expectNoSeriousA11yViolations(phone);

    // --- Continua uma pessoa só: o celular não aparece na sala nem toca o áudio dela.
    const peers = await other.evaluate(
      () =>
        (window as unknown as ProbeWindow).__probe.peers.filter(
          (peer) => peer.connectionState === "connected",
        ).length,
    );
    expect(peers).toBe(1);
    expect(await phone.evaluate(() => document.querySelectorAll("audio").length)).toBe(0);

    await expect(desk.getByRole("button", { name: "Virar câmera" })).toHaveCount(0);

    // --- Troca a quente para a câmera do computador, sem repetir faixa.
    await desk
      .getByRole("group", { name: "Câmera" })
      .getByRole("button", { name: "Computador" })
      .click();
    await expect(phone.getByText("Seu microfone está na chamada.")).toBeVisible();
    expect(await liveCaptures(desk)).toEqual(["video"]);
    await expect.poll(async () => (await received(other)).frames).toBeGreaterThan(5);

    // --- O celular sai: para tudo lá, e o computador fica mudo sem religar o microfone.
    await phone.getByRole("button", { name: "Desconectar" }).click();
    await expect(phone.getByText("Aparelho desconectado.")).toBeVisible();
    await expect.poll(() => liveCaptures(phone)).toEqual([]);
    await expect(desk.getByText(/você está sem microfone/).first()).toBeVisible();
    expect(await liveCaptures(desk)).toEqual(["video"]);
    // Os últimos pacotes ainda tocam por um instante; depois é silêncio total.
    await expect.poll(async () => (await received(other)).energy).toBe(0);

    // --- O código usado não vale de novo.
    await phone.getByRole("button", { name: "Conectar de novo" }).click();
    await phone.getByLabel("Código que aparece no computador").fill(code);
    await phone.getByRole("button", { name: "Conectar", exact: true }).click();
    await expect(phone.getByRole("alert").filter({ hasText: "já usado" })).toBeVisible();

    // --- Desligar a chamada encerra o celular também.
    const again = desk.waitForResponse(/rpc\/create_companion_session/);
    await desk.getByRole("button", { name: "Conectar celular ou tablet" }).click();
    const [second] = (await (await again).json()) as [{ code: string }];
    await phone.getByLabel("Código que aparece no computador").fill(second.code);
    await phone.getByRole("button", { name: "Conectar", exact: true }).click();
    await dialog.getByRole("button", { name: "Permitir" }).click();
    await expect(phone.getByText("Conectado ao computador.")).toBeVisible({ timeout: 25_000 });
    await phone.getByRole("button", { name: "Ligar microfone" }).click();
    await expect(phone.getByText("Seu microfone está na chamada.")).toBeVisible();

    // Tela do celular saiu da frente: a captura para e só volta com um toque.
    await phone.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => liveCaptures(phone)).toEqual([]);
    await expect(phone.getByText(/foram desligados quando você saiu/)).toBeVisible();
    await expect(desk.getByText(/microfone do celular está desligado/).first()).toBeVisible();
    await phone.getByRole("button", { name: "Ligar microfone" }).click();
    await expect(phone.getByText("Seu microfone está na chamada.")).toBeVisible();

    await controls.getByRole("button", { name: "Encerrar chamada" }).click();
    await expect(phone.getByText("A conexão foi encerrada no outro aparelho.")).toBeVisible();
    await expect.poll(() => liveCaptures(phone)).toEqual([]);
    await expect.poll(() => liveCaptures(desk)).toEqual([]);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await browser.close();
  }
});

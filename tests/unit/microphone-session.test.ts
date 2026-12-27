import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MicrophoneSession } from "@/modules/messaging/voice-call/microphone-session";
import { voicePrefsStore } from "@/modules/settings/voice-settings";
import {
  createStorageWindow,
  FakeMediaDevices,
} from "../helpers/fake-media-devices";
import { fakeAudioTrack } from "../helpers/fake-rtc";

let devices: FakeMediaDevices;
let session: MicrophoneSession;
let ready: MediaStream[];
let lost: string[];

function createSession() {
  ready = [];
  lost = [];
  session = new MicrophoneSession({
    onReady: (stream) => {
      ready.push(stream);
    },
    onLost: (message) => lost.push(message),
    onSpeaking: () => undefined,
  });
  return session;
}

/** Microfone que os amigos estão ouvindo agora. */
function current(): string | undefined {
  return ready.at(-1)?.getAudioTracks()[0]?.label;
}

async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

describe("microfone durante a chamada", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    devices = new FakeMediaDevices(["Notebook", "Mesa USB"]);
    vi.stubGlobal("window", createStorageWindow());
    vi.stubGlobal("navigator", { mediaDevices: devices });
    voicePrefsStore.reset();
    createSession();
  });

  afterEach(() => {
    session.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("troca para o microfone escolhido sem sair da chamada", async () => {
    await session.start();
    expect(current()).toBe("Notebook");
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    await wait(1_000);
    expect(current()).toBe("Mesa USB");
    expect(session.label).toBe("Mesa USB");
    expect(devices.live()).toEqual(["Mesa USB"]);
  });

  it("aplica na hora o que mudar no processamento do áudio", async () => {
    await session.start();
    voicePrefsStore.update({ noiseSuppression: false });
    await wait(1_000);
    expect(devices.getUserMedia).toHaveBeenLastCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: true,
      },
      video: false,
    });
    expect(devices.live()).toHaveLength(1);
  });

  it("não mexe no microfone quando a mudança é só na saída de áudio", async () => {
    await session.start();
    voicePrefsStore.update({ outputVolume: 40, outputDeviceId: "caixa" });
    await wait(1_000);
    expect(devices.opened).toEqual(["Notebook"]);
  });

  it("continua no microfone que sobrou quando o fone é desligado, ainda mudo", async () => {
    devices.plug("Fone", { asDefault: true });
    session.setMuted(true);
    await session.start();
    expect(current()).toBe("Fone");
    devices.unplug("Fone");
    await wait(1_000);
    expect(current()).toBe("Notebook");
    expect(ready.at(-1)?.getAudioTracks()[0]?.enabled).toBe(false);
    session.setMuted(false);
    expect(ready.at(-1)?.getAudioTracks()[0]?.enabled).toBe(true);
  });

  it("volta para o microfone preferido quando ele reaparece", async () => {
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    await session.start();
    devices.unplug("Mesa USB");
    await wait(1_000);
    expect(current()).toBe("Notebook");
    devices.plug("Mesa USB");
    await wait(1_000);
    expect(current()).toBe("Mesa USB");
    expect(devices.live()).toEqual(["Mesa USB"]);
  });

  it("acompanha a troca do microfone padrão do sistema", async () => {
    await session.start();
    devices.plug("Fone Bluetooth", { asDefault: true });
    await wait(1_000);
    expect(current()).toBe("Fone Bluetooth");
    devices.setSystemDefault("Notebook");
    await wait(1_000);
    expect(current()).toBe("Notebook");
  });

  it("ignora aparelho novo que não é o padrão nem o escolhido", async () => {
    await session.start();
    devices.plug("Webcam");
    await wait(1_000);
    expect(devices.opened).toEqual(["Notebook"]);
  });

  it("avisa quando fica sem microfone e recupera sozinho", async () => {
    devices.unplug("Mesa USB");
    await session.start();
    devices.unplug("Notebook");
    await wait(60_000);
    expect(session.stream).toBeNull();
    expect(lost.at(-1)).toContain("Nenhum microfone conectado");
    devices.plug("Fone");
    await wait(1_000);
    expect(current()).toBe("Fone");
    expect(session.stream).not.toBeNull();
  });

  it("quem entrou sem microfone ganha um ao conectar, sem começar a falar", async () => {
    devices.unplug("Mesa USB");
    devices.unplug("Notebook");
    await expect(session.start()).rejects.toThrow("Nenhum microfone conectado");
    session.setMuted(true);
    devices.plug("Fone");
    await wait(1_000);
    expect(current()).toBe("Fone");
    expect(ready.at(-1)?.getAudioTracks()[0]?.enabled).toBe(false);
  });

  it("solta o microfone atual quando o aparelho só abre um por vez", async () => {
    devices.exclusive = true;
    await session.start();
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    await wait(1_000);
    expect(current()).toBe("Mesa USB");
    expect(devices.live()).toEqual(["Mesa USB"]);
  });

  it("fala pelo padrão quando o escolhido está preso em outro aplicativo", async () => {
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    devices.busyIds.add("Mesa USB");
    await session.start();
    expect(current()).toBe("Notebook");
    expect(lost).toEqual([]);
  });

  it("mantém os ajustes de áudio quando o escolhido não existe mais", async () => {
    voicePrefsStore.update({
      inputDeviceId: "Fone antigo",
      noiseSuppression: false,
    });
    await session.start();
    expect(current()).toBe("Notebook");
    expect(devices.getUserMedia).toHaveBeenLastCalledWith({
      audio: {
        echoCancellation: true,
        noiseSuppression: false,
        autoGainControl: true,
      },
      video: false,
    });
  });

  it("mantém o microfone atual quando o novo é negado", async () => {
    await session.start();
    devices.deniedIds.add("Mesa USB");
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    await wait(1_000);
    expect(current()).toBe("Notebook");
    expect(devices.live()).toEqual(["Notebook"]);
    expect(lost).toEqual([]);
  });

  it("abre uma vez só para uma rajada de avisos do sistema", async () => {
    await session.start();
    devices.plug("Fone", { asDefault: true });
    for (let index = 0; index < 5; index += 1) {
      devices.dispatchEvent(new Event("devicechange"));
      await wait(20);
    }
    await wait(2_000);
    expect(devices.opened).toEqual(["Notebook", "Fone"]);
  });

  it("vale a última escolha mesmo que a anterior termine de abrir depois", async () => {
    await session.start();
    devices.hold();
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    await wait(500);
    voicePrefsStore.update({ inputDeviceId: "Notebook" });
    await wait(500);
    devices.release();
    await wait(500);
    expect(current()).toBe("Notebook");
    expect(devices.live()).toEqual(["Notebook"]);
  });

  it("reabre o microfone que o sistema deixou sem som", async () => {
    await session.start();
    const track = devices.tracks[0];
    if (!track) throw new Error("sem faixa");
    track.muted = true;
    track.dispatchEvent(new Event("mute"));
    await wait(1_000);
    expect(devices.opened).toHaveLength(1);
    await wait(10_000);
    expect(devices.opened).toHaveLength(2);
  });

  it("tenta de novo na hora quando a pessoa pede", async () => {
    devices.deniedIds.add("Notebook");
    await expect(session.start()).rejects.toThrow("Permissão de microfone");
    expect(await session.retry()).toBe(false);
    devices.deniedIds.clear();
    expect(await session.retry()).toBe(true);
    expect(current()).toBe("Notebook");
  });

  it("não reabre nada depois de encerrada", async () => {
    await session.start();
    voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
    session.close();
    devices.plug("Fone", { asDefault: true });
    await wait(30_000);
    expect(devices.opened).toEqual(["Notebook"]);
    expect(devices.live()).toEqual([]);
  });

  describe("com volume do microfone ajustado", () => {
    let gains: Array<{ gain: { value: number } }>;

    beforeEach(() => {
      gains = [];
      Object.assign(window, {
        AudioContext: class {
          state = "running";
          createMediaStreamSource = () => ({ connect: () => undefined });
          createGain = () => {
            const node = { gain: { value: 1 }, connect: () => undefined };
            gains.push(node);
            return node;
          };
          createMediaStreamDestination = () => {
            const track = fakeAudioTrack("Processado");
            return {
              stream: {
                getTracks: () => [track],
                getAudioTracks: () => [track],
                getVideoTracks: () => [],
              },
            };
          };
          createAnalyser = () => ({
            frequencyBinCount: 0,
            getByteFrequencyData: () => undefined,
          });
          addEventListener = () => undefined;
          resume = async () => undefined;
          close = async () => undefined;
        },
      });
      voicePrefsStore.update({ inputVolume: 150 });
      createSession();
    });

    it("percebe que o aparelho saiu, mesmo com a faixa processada viva", async () => {
      await session.start();
      expect(session.label).toBe("Notebook");
      devices.unplug("Notebook");
      await wait(1_000);
      expect(session.label).toBe("Mesa USB");
      expect(devices.live()).toEqual(["Mesa USB"]);
    });

    it("ajusta o volume sem reabrir o microfone", async () => {
      await session.start();
      voicePrefsStore.update({ inputVolume: 80 });
      await wait(1_000);
      expect(gains.at(-1)?.gain.value).toBeCloseTo(0.8);
      expect(devices.opened).toEqual(["Notebook"]);
    });
  });

  describe("microfone do celular (Codit Connect)", () => {
    /** Faixa remota: parar a cópia não pode parar a original. */
    function remoteTrack() {
      const track = fakeAudioTrack("Celular", "remoto");
      return Object.assign(track, { clone: () => fakeAudioTrack("Celular", "remoto") });
    }

    beforeEach(() => {
      vi.stubGlobal(
        "MediaStream",
        class {
          constructor(private readonly tracks: MediaStreamTrack[]) {}
          getTracks = () => this.tracks;
          getAudioTracks = () => this.tracks;
          getVideoTracks = () => [];
        },
      );
    });

    it("solta o microfone do computador e volta a ele só quando a pessoa pede", async () => {
      await session.start();
      const track = remoteTrack();
      await session.useExternal(track as unknown as MediaStreamTrack);
      expect(current()).toBe("Celular");
      expect(devices.live()).toEqual([]);

      await session.useOwn();
      expect(current()).toBe("Notebook");
      expect(track.readyState).toBe("live");
    });

    it("mantém o mudo ao trocar de aparelho", async () => {
      session.setMuted(true);
      await session.start();
      await session.useExternal(remoteTrack() as unknown as MediaStreamTrack);
      expect(ready.at(-1)?.getAudioTracks()[0]?.enabled).toBe(false);
    });

    it("sem o celular fica mudo: nem plugar um fone religa a captura", async () => {
      await session.start();
      await session.useExternal(remoteTrack() as unknown as MediaStreamTrack);
      session.park("O celular saiu.");
      expect(session.stream).toBeNull();
      expect(lost).toEqual(["O celular saiu."]);

      devices.plug("Fone", { asDefault: true });
      voicePrefsStore.update({ inputDeviceId: "Mesa USB" });
      await wait(60_000);
      expect(session.stream).toBeNull();
      expect(devices.live()).toEqual([]);

      expect(await session.retry()).toBe(true);
      expect(devices.live()).toEqual(["Mesa USB"]);
    });
  });
});

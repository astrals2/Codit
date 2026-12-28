import { describe, expect, it, vi } from "vitest";
import {
  buildDiagnosticsExport,
  classifyCallQuality,
} from "@/modules/messaging/voice-call/call-quality";
import { MediaWindowReader, type StatsEntry } from "@/modules/messaging/voice-call/media-window";
import { CallQualityController } from "@/modules/messaging/voice-call/quality-controller";
import {
  bitrateCeilingKbps,
  initialAdaptiveState,
  QUALITY_PLANS,
  stepAdaptiveBitrate,
  type AdaptiveState,
  type CallQualityPreset,
  type LinkSample,
} from "@/modules/messaging/voice-call/quality-presets";
import type {
  PeerCallDiagnostics,
  PeerConnectionEntry,
} from "@/modules/messaging/voice-call/voice-call-types";

const NO_LIMITS = { screenTrackIds: new Set<string>(), capBpsByTrack: new Map<string, number>() };

function peer(overrides: Partial<PeerCallDiagnostics> = {}): PeerCallDiagnostics {
  return {
    remoteUserId: "11111111-1111-4111-8111-111111111111",
    remoteLabel: "Ana Souza",
    iceConnectionState: "connected",
    connectionState: "connected",
    candidateType: "host",
    usingTurn: false,
    localProtocol: "udp",
    relayProtocol: "unknown",
    packetsLost: 0,
    packetLossPct: 0,
    rttMs: 40,
    jitterMs: 4,
    connectMs: 900,
    media: null,
    ...overrides,
  };
}

describe("MediaWindowReader", () => {
  function stats(bytes: number, received: number, lost: number): StatsEntry[] {
    return [
      { id: "src", type: "media-source", trackIdentifier: "tela-1" },
      { id: "vp9", type: "codec", mimeType: "video/VP9" },
      {
        id: "out",
        type: "outbound-rtp",
        kind: "video",
        mediaSourceId: "src",
        codecId: "vp9",
        bytesSent: bytes,
        framesPerSecond: 15,
        frameWidth: 1920,
        frameHeight: 1080,
        qualityLimitationReason: "bandwidth",
        targetBitrate: 400_000,
      },
      { id: "in", type: "inbound-rtp", kind: "audio", bytesReceived: 0, packetsReceived: received, packetsLost: lost },
      { id: "remote", type: "remote-inbound-rtp", fractionLost: 0.034 },
    ];
  }

  it("mede só a diferença entre duas leituras", () => {
    const reader = new MediaWindowReader();
    expect(reader.read(stats(1_000_000, 1000, 100), 0, NO_LIMITS)).toBeNull();
    const window = reader.read(stats(1_250_000, 1095, 105), 2_000, {
      ...NO_LIMITS,
      screenTrackIds: new Set(["tela-1"]),
    })!;
    expect(window.sendKbps).toBe(1000);
    expect(window.receiveLossPct).toBe(5);
    expect(window.sendLossPct).toBe(3.4);
    expect(window.sent).toEqual([
      expect.objectContaining({
        kind: "screen",
        kbps: 1000,
        codec: "VP9",
        height: 1080,
        limitation: "none",
      }),
    ]);
  });

  it("só culpa a internet depois de acelerar e longe do nosso próprio teto", () => {
    const limitationAt = (now: number, capBps: number) => {
      const reader = new MediaWindowReader();
      const limits = { ...NO_LIMITS, capBpsByTrack: new Map([["tela-1", capBps]]) };
      reader.read(stats(0, 0, 0), 0, limits);
      return reader.read(stats(250_000, 10, 0), now, limits)!.sent[0]!.limitation;
    };
    expect(limitationAt(2_000, 1_500_000)).toBe("none");
    expect(limitationAt(30_000, 1_500_000)).toBe("bandwidth");
    expect(limitationAt(30_000, 500_000)).toBe("none");
  });

  it("ignora leitura avulsa logo depois da anterior", () => {
    const reader = new MediaWindowReader();
    reader.read(stats(0, 0, 0), 0, NO_LIMITS);
    const window = reader.read(stats(250_000, 10, 0), 2_000, NO_LIMITS);
    expect(reader.read(stats(250_100, 10, 0), 2_100, NO_LIMITS)).toBe(window);
  });
});

describe("classifyCallQuality", () => {
  it("não opina antes de alguém conectar", () => {
    expect(classifyCallQuality([])).toBeNull();
    expect(classifyCallQuality([peer({ connectionState: "connecting" })])).toBeNull();
  });

  it("vale a pior conexão e diz o motivo", () => {
    expect(classifyCallQuality([peer()])).toEqual({ level: "good", reasons: [] });
    expect(classifyCallQuality([peer(), peer({ rttMs: 350 })])).toEqual({
      level: "unstable",
      reasons: ["latency"],
    });
    expect(
      classifyCallQuality([peer({ rttMs: 350 }), peer({ connectionState: "disconnected" })]),
    ).toEqual({ level: "weak", reasons: ["reconnecting"] });
  });

  it("o texto exportado não leva nome nem identificador", () => {
    const text = buildDiagnosticsExport([peer()], { hasTurnConfigured: true, preset: "auto" });
    expect(text).not.toContain("Ana");
    expect(text).not.toContain("11111111");
    expect(JSON.parse(text)).toMatchObject({ preset: "auto", peers: [{ peer: 1, rttMs: 40 }] });
  });
});

describe("orçamento e ajuste de bitrate", () => {
  it("divide o envio entre as pessoas e nunca passa do total do preset", () => {
    const one = new Set(["screen"] as const);
    const both = new Set(["screen", "camera"] as const);
    expect(bitrateCeilingKbps("auto", "screen", 1, one)).toBe(QUALITY_PLANS.auto.screen.maxKbps);
    for (const peers of [3, 5, 9]) {
      const total =
        peers *
        (bitrateCeilingKbps("auto", "screen", peers, both) +
          bitrateCeilingKbps("auto", "camera", peers, both));
      expect(total).toBeLessThanOrEqual(QUALITY_PLANS.auto.uploadKbps * 1.01);
    }
  });

  const good: LinkSample = { lossPct: 0, rttMs: 40, limitation: "none" };
  const lossy: LinkSample = { lossPct: 7, rttMs: 140, limitation: "none" };
  const run = (state: AdaptiveState, samples: LinkSample[]) =>
    samples.reduce((current, sample) => stepAdaptiveBitrate(current, sample, 200, 2000), state);

  it("uma leitura ruim sozinha não muda nada; duas seguidas derrubam 30%", () => {
    const start = run(initialAdaptiveState(2000), [good]);
    expect(run(start, [lossy]).kbps).toBe(2000);
    expect(run(start, [lossy, good, lossy]).kbps).toBe(2000);
    expect(run(start, [lossy, lossy]).kbps).toBe(1400);
    expect(run(start, [{ ...lossy, lossPct: 20 }]).kbps).toBe(1400);
  });

  it("nunca desce do piso, e volta em passos até o teto", () => {
    const floor = run(initialAdaptiveState(2000), [good, ...Array(40).fill(lossy)]);
    expect(floor.kbps).toBe(200);
    expect(run(floor, Array(3).fill(good)).kbps).toBe(200);
    expect(run(floor, Array(4).fill(good)).kbps).toBe(500);
    expect(run(floor, Array(80).fill(good)).kbps).toBe(2000);
  });

  it("perda sem fila no caminho não derruba a imagem", () => {
    const wifi: LinkSample = { ...good, lossPct: 7 };
    expect(run(initialAdaptiveState(2000), Array(20).fill(wifi)).kbps).toBe(2000);
  });

  it("processador no limite reduz quadros, não bitrate", () => {
    const cpu: LinkSample = { ...good, limitation: "cpu" };
    expect(run(initialAdaptiveState(2000), [cpu, cpu])).toMatchObject({ kbps: 2000, halfFps: true });
  });
});

describe("CallQualityController", () => {
  function setup(encodings: object[] = [{}]) {
    const setParameters = vi.fn<(parameters: RTCRtpSendParameters) => Promise<void>>(async () => undefined);
    const track = { contentHint: "", applyConstraints: vi.fn(async () => undefined) };
    const sender = {
      track,
      getParameters: () => ({ encodings: encodings.map((item) => ({ ...item })) }),
      setParameters,
    };
    const entry = {
      remoteSessionId: "s1",
      cameraSender: null,
      screenSender: sender,
      lastDiagnostics: null,
    } as unknown as PeerConnectionEntry;
    let preset: CallQualityPreset = "auto";
    const controller = new CallQualityController({
      peers: () => new Map([["u1", entry]]),
      localTrack: (kind) => (kind === "screen" ? (track as unknown as MediaStreamTrack) : null),
      preset: () => preset,
    });
    return { controller, entry, track, setParameters, choose: (next: CallQualityPreset) => (preset = next) };
  }

  it("aplica teto, quadros e preservação do texto, e troca com o preset", async () => {
    const { controller, track, setParameters, choose } = setup();
    await controller.apply();
    expect(setParameters.mock.lastCall![0]).toMatchObject({
      degradationPreference: "maintain-resolution",
      encodings: [{ maxBitrate: 2_000_000, maxFramerate: 15 }],
    });
    choose("motion");
    await controller.apply();
    expect(track.contentHint).toBe("motion");
    expect(setParameters.mock.lastCall![0]).toMatchObject({
      degradationPreference: "maintain-framerate",
      encodings: [{ maxBitrate: 4_000_000, maxFramerate: 60 }],
    });
  });

  it("só escreve no sender quando algo mudou", async () => {
    const { controller, entry, setParameters } = setup();
    await controller.apply();
    entry.lastDiagnostics = peer({
      media: { sendKbps: 0, receiveKbps: 0, sendLossPct: 0, receiveLossPct: 0, sent: [], received: [] },
    });
    await controller.tick();
    expect(setParameters).toHaveBeenCalledTimes(1);
    entry.lastDiagnostics.media!.sendLossPct = 20;
    await controller.tick();
    expect(setParameters.mock.lastCall![0].encodings[0]!.maxBitrate).toBe(1_400_000);
  });

  it("tenta de novo enquanto a conexão não terminou de negociar", async () => {
    const encodings: object[] = [];
    const { controller, setParameters } = setup(encodings);
    await controller.apply();
    expect(setParameters).not.toHaveBeenCalled();
    encodings.push({});
    await controller.tick();
    expect(setParameters).toHaveBeenCalledTimes(1);
  });
});

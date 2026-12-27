import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCompanionUrl,
  COMPANION_LOST_MS,
  companionMediaSchema,
  describeCompanionDevice,
  normalizeCompanionCode,
  parseControlMessage,
  readCompanionToken,
  type CompanionMedia,
  type CompanionSignal,
} from "@/modules/messaging/companion/companion-protocol";
import type { CompanionState } from "@/modules/messaging/companion/companion-service";

const server = vi.hoisted(() => ({
  state: null as CompanionState | null,
  approve: vi.fn(),
  end: vi.fn(),
}));
const wire = vi.hoisted(() => ({
  sent: [] as CompanionSignal[],
  receive: (() => undefined) as (signal: CompanionSignal) => void,
  closed: false,
}));

vi.mock("@/modules/messaging/companion/companion-service", async (original) => ({
  ...(await original<object>()),
  createCompanionPairing: vi.fn(async () => ({
    id: "sessao",
    token: "a".repeat(64),
    code: "ABCD2345",
    primaryKey: "chave-do-computador",
    expiresAt: Date.now() + 180_000,
  })),
  readCompanionState: vi.fn(async () => server.state),
  approveCompanionPairing: server.approve,
  endCompanionPairing: server.end,
}));
vi.mock("@/modules/messaging/companion/companion-channel", () => ({
  openCompanionChannel: (params: { onSignal: (signal: CompanionSignal) => void }) => {
    wire.receive = params.onSignal;
    return {
      send: async (signal: CompanionSignal) => void wire.sent.push(signal),
      close: () => (wire.closed = true),
    };
  },
}));

import { CompanionHost } from "@/modules/messaging/companion/companion-host";

const PHONE = "aparelho-certo";
const OTHER = "aparelho-errado";

class StubPeer {
  static all: StubPeer[] = [];
  connectionState: RTCPeerConnectionState = "new";
  remoteDescription: unknown = null;
  localDescription: { type: string; sdp: string } | null = null;
  offers: string[] = [];
  ontrack: (event: { track: unknown }) => void = () => undefined;
  ondatachannel: (event: { channel: unknown }) => void = () => undefined;
  onconnectionstatechange: () => void = () => undefined;
  onicecandidate: unknown = null;
  constructor() {
    StubPeer.all.push(this);
  }
  async setRemoteDescription(description: { sdp: string }) {
    this.remoteDescription = description;
    this.offers.push(description.sdp);
  }
  async setLocalDescription() {
    this.localDescription = { type: "answer", sdp: `resposta-${this.offers.length}` };
  }
  async addIceCandidate() {}
  close() {
    this.connectionState = "closed";
  }
  go(state: RTCPeerConnectionState) {
    this.connectionState = state;
    this.onconnectionstatechange();
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const state = (status: CompanionState["status"]): CompanionState => ({
  status,
  deviceLabel: status === "waiting" ? null : "Android · Chrome",
  expiresAt: Date.now() + 120_000,
});

function createHost() {
  const media: CompanionMedia[] = [];
  const ended: string[] = [];
  const host = new CompanionHost({
    client: {} as never,
    conversationId: "conversa",
    iceServers: () => [],
    onMedia: (next) => media.push(next),
    onChange: () => undefined,
    onEnded: (reason) => ended.push(reason),
  });
  return { host, media, ended };
}

async function pairUntilRequested(host: CompanionHost) {
  server.state = state("waiting");
  await host.start();
  server.state = state("requested");
  wire.receive({ from: "guest", deviceId: PHONE, kind: "hello" });
  await settle();
}

/** Aprova, negocia e liga a câmera do celular. */
async function connect(host: CompanionHost) {
  await pairUntilRequested(host);
  expect(await host.approve()).toBe(true);
  wire.receive({ from: "guest", deviceId: PHONE, kind: "offer", seq: 1, sdp: "oferta-1" });
  await settle();
  const peer = StubPeer.all[0]!;
  const track = { kind: "video", stop: vi.fn() };
  const control: Record<string, unknown> = { label: "control", readyState: "open", send: vi.fn() };
  peer.ontrack({ track });
  peer.ondatachannel({ channel: control });
  (control.onmessage as (event: { data: string }) => void)({
    data: JSON.stringify({ camera: true, microphone: false, facing: "environment" }),
  });
  peer.go("connected");
  return { peer, track, control };
}

describe("regras puras do pareamento", () => {
  it("aceita o código como a pessoa digitar e recusa o que não é código", () => {
    expect(normalizeCompanionCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normalizeCompanionCode("ABCD-234")).toBeNull();
    // 0, 1, I, L e O nunca aparecem: confundem na leitura.
    expect(normalizeCompanionCode("ABCD-0I1L")).toBeNull();
  });

  it("leva o segredo só no fragmento do endereço", () => {
    const token = "0f".repeat(32);
    const url = new URL(buildCompanionUrl(token, "https://codit.test"));
    expect(url.pathname + url.search).toBe("/conectar");
    expect(readCompanionToken(url.hash)).toBe(token);
    expect(readCompanionToken("#t=curto")).toBeNull();
  });

  it("descreve o aparelho sem versão nem modelo", () => {
    expect(
      describeCompanionDevice(
        "Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 Chrome/139.0 Mobile Safari/537.36",
      ),
    ).toBe("Android · Chrome");
  });

  it("ignora mensagem de controle malformada", () => {
    expect(parseControlMessage(companionMediaSchema, "{")).toBeNull();
    expect(parseControlMessage(companionMediaSchema, '{"camera":"sim"}')).toBeNull();
    expect(parseControlMessage(companionMediaSchema, new ArrayBuffer(4))).toBeNull();
  });
});

describe("computador recebendo o celular", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("RTCPeerConnection", StubPeer);
    StubPeer.all = [];
    wire.sent = [];
    wire.closed = false;
    server.approve.mockReset().mockResolvedValue(true);
    server.end.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("não negocia mídia antes de a pessoa permitir", async () => {
    const { host } = createHost();
    await pairUntilRequested(host);
    wire.receive({ from: "guest", deviceId: PHONE, kind: "offer", seq: 1, sdp: "oferta" });
    await settle();
    expect(StubPeer.all).toHaveLength(0);
    expect(host.snapshot).toMatchObject({ phase: "requested", code: null, url: null });
  });

  it("só ouve o aparelho que usou o código", async () => {
    const { host } = createHost();
    await pairUntilRequested(host);
    await host.approve();
    wire.receive({ from: "guest", deviceId: OTHER, kind: "offer", seq: 1, sdp: "intruso" });
    wire.receive({ from: "guest", deviceId: OTHER, kind: "bye" });
    await settle();
    expect(StubPeer.all).toHaveLength(0);
    expect(host.snapshot.phase).toBe("connecting");
  });

  it("não aprova se o servidor recusar", async () => {
    const { host, ended } = createHost();
    await pairUntilRequested(host);
    server.approve.mockResolvedValue(false);
    expect(await host.approve()).toBe(false);
    expect(ended).toEqual(["expired"]);
  });

  it("repete a resposta quando a oferta chega de novo, sem renegociar", async () => {
    const { host } = createHost();
    const { peer } = await connect(host);
    wire.receive({ from: "guest", deviceId: PHONE, kind: "offer", seq: 1, sdp: "oferta-1" });
    await settle();
    expect(peer.offers).toEqual(["oferta-1"]);
    expect(wire.sent.filter((signal) => signal.kind === "answer")).toHaveLength(2);
  });

  it("entrega a câmera só enquanto ela está ligada no celular", async () => {
    const { host, media } = createHost();
    const { track, control } = await connect(host);
    expect(media).toEqual([{ camera: true, microphone: false, facing: "environment" }]);
    expect(host.cameraTrack).toBe(track);
    expect(host.microphoneTrack).toBeNull();
    (control.onmessage as (event: { data: string }) => void)({
      data: JSON.stringify({ camera: false, microphone: false, facing: "user" }),
    });
    expect(host.cameraTrack).toBeNull();
  });

  it("espera uma queda curta e encerra tudo na definitiva", async () => {
    const { host, ended } = createHost();
    const { peer, track } = await connect(host);
    peer.go("disconnected");
    expect(host.snapshot.phase).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(COMPANION_LOST_MS - 1_000);
    peer.go("connected");
    await vi.advanceTimersByTimeAsync(COMPANION_LOST_MS);
    expect(ended).toEqual([]);

    peer.go("failed");
    await vi.advanceTimersByTimeAsync(COMPANION_LOST_MS);
    expect(ended).toEqual(["lost"]);
    expect(track.stop).toHaveBeenCalled();
    expect(peer.connectionState).toBe("closed");
    expect(host.cameraTrack).toBeNull();
    expect(server.end).toHaveBeenCalledTimes(1);
    await settle();
    expect(wire.closed).toBe(true);
  });

  it("para quando a autorização é revogada no servidor", async () => {
    const { host, ended } = createHost();
    await connect(host);
    server.state = state("ended");
    await vi.advanceTimersByTimeAsync(61_000);
    expect(ended).toEqual(["expired"]);
    expect(host.snapshot.phase).toBe("ended");
  });
});

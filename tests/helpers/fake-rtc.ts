// RTCPeerConnection simulado. Dois lados conectam quando cada um guarda a
// descrição atual do outro; a mídia cai quando a rede de um deles cai e só volta
// com um ICE restart. O dono de cada conexão vem da URL TURN (`turn:<dono>.test`).

type Description = { type: "offer" | "answer"; sdp: string };

const ICE_DISCONNECT_MS = 5_000;
const ICE_FAILED_MS = 15_000;
/** Criar a oferta leva um instante, e a do outro lado pode chegar no meio. */
const CREATE_OFFER_MS = 2;
/** A primeira rota demora isso; no Chrome, desfazer a oferta antes trava a coleta. */
const FIRST_ROUTE_MS = 20;

let nextId = 0;

function readSdpField(description: Description | null, field: string): string {
  return (
    description?.sdp.match(new RegExp(`a=${field}:(?:sha-256 )?(\\S+)`))?.[1] ??
    ""
  );
}

export function fakeAudioTrack(label = "Microfone", deviceId = "mic-1") {
  const track = Object.assign(new EventTarget(), {
    kind: "audio" as const,
    label,
    enabled: true,
    muted: false,
    readyState: "live" as "live" | "ended",
    getSettings: () => ({ deviceId }),
    stop() {
      track.readyState = "ended";
    },
    /** O sistema tirou o dispositivo: o navegador encerra a faixa sozinho. */
    unplug() {
      track.readyState = "ended";
      track.dispatchEvent(new Event("ended"));
    },
  });
  return track;
}

export type FakeAudioTrack = ReturnType<typeof fakeAudioTrack>;

export function fakeAudioStream(track: FakeAudioTrack = fakeAudioTrack()) {
  nextId += 1;
  return {
    id: `stream-${nextId}`,
    getTracks: () => [track],
    getAudioTracks: () => [track],
    getVideoTracks: () => [],
  } as unknown as MediaStream;
}

export function fakeCameraStream() {
  nextId += 1;
  const track = Object.assign(fakeAudioTrack("Câmera", "cam-1"), {
    id: `camera-${nextId}`,
    kind: "video" as const,
  });
  return {
    id: `stream-${nextId}`,
    getTracks: () => [track],
    getAudioTracks: () => [],
    getVideoTracks: () => [track],
  } as unknown as MediaStream;
}

export class FakeRtcNetwork {
  readonly connections: FakePeerConnection[] = [];
  private readonly offline = new Set<string>();
  private readonly jammed = new Set<string>();

  /** A próxima conexão do dono nasce com a coleta de rotas travada. */
  jamNextConnection(owner: string): void {
    this.jammed.add(owner);
  }

  /** Classe para `vi.stubGlobal("RTCPeerConnection", ...)`. */
  createConstructor() {
    const connections = this.connections;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const network = this;
    return class extends FakePeerConnection {
      constructor(config: { iceServers: RTCIceServer[] }) {
        super(network, config);
        this.stuck = network.jammed.delete(this.owner);
        connections.push(this);
      }
    };
  }

  isOffline(owner: string): boolean {
    return this.offline.has(owner);
  }

  goOffline(owner: string): void {
    this.offline.add(owner);
    for (const connection of this.connections) {
      if (connection.owner === owner || connection.remote()?.owner === owner) {
        connection.losePath();
      }
    }
  }

  goOnline(owner: string): void {
    this.offline.delete(owner);
  }

  /** O processo do dono morreu: as conexões somem sem avisar ninguém. */
  crash(owner: string): void {
    this.goOffline(owner);
    for (const connection of this.connections) {
      if (connection.owner === owner) {
        connection.kill();
      }
    }
  }

  /** Conexões abertas do dono (as encerradas não contam). */
  open(owner: string): FakePeerConnection[] {
    return this.connections.filter(
      (connection) =>
        connection.owner === owner && connection.signalingState !== "closed",
    );
  }

  /** Há mídia de verdade entre os dois donos? */
  hasMedia(a: string, b: string): boolean {
    return this.open(a).some(
      (connection) =>
        connection.connectionState === "connected" &&
        connection.remote()?.owner === b &&
        connection.remote()?.connectionState === "connected",
    );
  }
}

export class FakePeerConnection {
  readonly owner: string;
  readonly fingerprint: string;
  signalingState = "stable";
  connectionState = "new";
  iceConnectionState = "new";
  onnegotiationneeded: (() => unknown) | null = null;
  onicecandidate: ((event: unknown) => void) | null = null;
  ontrack: ((event: unknown) => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  /** Faixas que este lado envia, na ordem em que foram publicadas. */
  readonly senders: Array<{ track: unknown }> = [];

  private ufrag = 1;
  private restartRequested = false;
  private negotiationQueued = false;
  private pathBroken = false;
  private dead = false;
  private pendingLocal: Description | null = null;
  private pendingRemote: Description | null = null;
  private currentLocal: Description | null = null;
  private currentRemote: Description | null = null;
  private failTimer: ReturnType<typeof setTimeout> | null = null;
  private announcedRemote = "";
  private gathering: "idle" | "starting" | "running" = "idle";
  private lastOperation: Promise<void> = Promise.resolve();
  private pendingOperations = 0;
  /** Coleta travada: a negociação termina, mas a conexão nunca sai de "new". */
  stuck = false;

  constructor(
    private readonly network: FakeRtcNetwork,
    config: { iceServers: RTCIceServer[] },
  ) {
    nextId += 1;
    this.fingerprint = `FP-${nextId}`;
    const urls = config.iceServers.flatMap((server) => server.urls);
    this.owner =
      urls
        .map((url) => /^turn:([a-z0-9]+)\.test/.exec(url)?.[1])
        .find(Boolean) ?? "?";
  }

  get localDescription(): Description | null {
    return this.pendingLocal ?? this.currentLocal;
  }

  get remoteDescription(): Description | null {
    return this.pendingRemote ?? this.currentRemote;
  }

  private describe(type: "offer" | "answer"): Description {
    return {
      type,
      sdp: `v=0\r\na=ice-ufrag:u${this.ufrag}\r\na=fingerprint:sha-256 ${this.fingerprint}\r\n`,
    };
  }

  private requestNegotiation(): void {
    if (this.negotiationQueued) {
      return;
    }
    this.negotiationQueued = true;
    queueMicrotask(() => {
      this.negotiationQueued = false;
      // O navegador também não pede negociação com uma descrição na fila.
      const isIdle =
        this.signalingState === "stable" && this.pendingOperations === 0;
      if (isIdle && !this.dead) {
        this.onnegotiationneeded?.();
      }
    });
  }

  addTrack(track: unknown) {
    const sender = {
      track,
      replaceTrack: async (next: unknown) => {
        sender.track = next;
      },
    };
    this.senders.push(sender);
    this.requestNegotiation();
    return sender;
  }

  removeTrack(): void {
    this.requestNegotiation();
  }

  addTransceiver() {
    this.requestNegotiation();
    const transceiver = {
      direction: "recvonly",
      sender: {
        track: null as unknown,
        replaceTrack: async (next: unknown) => {
          transceiver.sender.track = next;
          this.senders.push(transceiver.sender);
        },
      },
    };
    return transceiver;
  }

  restartIce(): void {
    this.restartRequested = true;
    this.requestNegotiation();
  }

  /** Como no navegador, uma descrição só é aplicada depois da anterior. */
  private async enqueue(operation: () => Promise<void>): Promise<void> {
    const previous = this.lastOperation;
    let release = () => {};
    this.lastOperation = new Promise((resolve) => {
      release = resolve;
    });
    this.pendingOperations += 1;
    await previous;
    try {
      await operation();
    } finally {
      this.pendingOperations -= 1;
      release();
    }
  }

  setLocalDescription(description?: { type: string }): Promise<void> {
    return this.enqueue(() => this.applyLocal(description));
  }

  setRemoteDescription(description: Description): Promise<void> {
    return this.enqueue(() => this.applyRemote(description));
  }

  private async applyLocal(description?: { type: string }): Promise<void> {
    this.assertOpen();
    if (description?.type === "rollback") {
      this.pendingLocal = null;
      this.signalingState = "stable";
      return;
    }
    if (this.restartRequested) {
      this.restartRequested = false;
      this.ufrag += 1;
    }
    if (this.signalingState === "have-remote-offer") {
      this.currentLocal = this.describe("answer");
      this.currentRemote = this.pendingRemote;
      this.pendingRemote = null;
      this.signalingState = "stable";
      this.connect();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, CREATE_OFFER_MS));
    this.assertOpen();
    this.pendingLocal = this.describe("offer");
    this.signalingState = "have-local-offer";
    this.gatherRoutes();
  }

  private gatherRoutes(): void {
    if (this.gathering !== "idle") {
      return;
    }
    this.gathering = "starting";
    setTimeout(() => {
      this.gathering = "running";
      if (!this.dead && !this.stuck) {
        const init = { candidate: `candidate:${this.fingerprint}` };
        this.onicecandidate?.({ candidate: { toJSON: () => init } });
      }
    }, FIRST_ROUTE_MS);
  }

  private async applyRemote(description: Description): Promise<void> {
    this.assertOpen();
    const known = readSdpField(this.currentRemote, "fingerprint");
    if (known && known !== readSdpField(description, "fingerprint")) {
      // Outra conexão do lado remoto: seções e credenciais não casam mais.
      throw new DOMException("m-lines order mismatch", "InvalidAccessError");
    }
    if (description.type === "offer") {
      if (this.signalingState === "have-local-offer") {
        this.pendingLocal = null;
        this.stuck ||= this.gathering === "starting";
      }
      const restarted =
        this.currentRemote &&
        readSdpField(this.currentRemote, "ice-ufrag") !==
          readSdpField(description, "ice-ufrag");
      if (restarted) {
        // Quem responde a um ICE restart também troca as próprias credenciais.
        this.ufrag += 1;
      }
      this.pendingRemote = description;
      this.signalingState = "have-remote-offer";
      return;
    }
    if (this.signalingState !== "have-local-offer") {
      throw new DOMException("wrong state", "InvalidStateError");
    }
    this.currentLocal = this.pendingLocal;
    this.pendingLocal = null;
    this.currentRemote = description;
    this.signalingState = "stable";
    this.connect();
  }

  async addIceCandidate(): Promise<void> {}

  async getStats(): Promise<Map<string, unknown>> {
    return new Map();
  }

  remote(): FakePeerConnection | null {
    const fingerprint = readSdpField(this.currentRemote, "fingerprint");
    return (
      this.network.connections.find(
        (connection) => connection.fingerprint === fingerprint,
      ) ?? null
    );
  }

  close(): void {
    const peer = this.remote();
    this.kill();
    peer?.losePath();
  }

  kill(): void {
    this.dead = true;
    this.signalingState = "closed";
    this.connectionState = "closed";
    this.clearFailTimer();
  }

  /** O caminho de rede sumiu: `disconnected` em 5 s e `failed` depois. */
  losePath(): void {
    if (this.dead || this.pathBroken || this.connectionState === "new") {
      return;
    }
    this.pathBroken = true;
    this.clearFailTimer();
    this.failTimer = setTimeout(() => {
      this.setConnectionState("disconnected");
      this.failTimer = setTimeout(
        () => this.setConnectionState("failed"),
        ICE_FAILED_MS - ICE_DISCONNECT_MS,
      );
    }, ICE_DISCONNECT_MS);
  }

  private connect(): void {
    const peer = this.remote();
    const agreed =
      peer &&
      !peer.dead &&
      this.currentRemote?.sdp === peer.currentLocal?.sdp &&
      peer.currentRemote?.sdp === this.currentLocal?.sdp;
    if (
      !agreed ||
      this.stuck ||
      peer.stuck ||
      this.network.isOffline(this.owner) ||
      this.network.isOffline(peer.owner)
    ) {
      return;
    }
    for (const side of [this, peer]) {
      side.pathBroken = false;
      side.clearFailTimer();
      side.setConnectionState("connected");
      side.announceRemoteAudio();
    }
  }

  private announceRemoteAudio(): void {
    const fingerprint = readSdpField(this.currentRemote, "fingerprint");
    if (this.announcedRemote === fingerprint) {
      return;
    }
    this.announcedRemote = fingerprint;
    const track = fakeAudioTrack("Áudio remoto");
    this.ontrack?.({ track, streams: [fakeAudioStream(track)] });
  }

  private setConnectionState(state: string): void {
    if (this.dead || this.connectionState === state) {
      return;
    }
    this.connectionState = state;
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.();
    this.onconnectionstatechange?.();
  }

  private clearFailTimer(): void {
    if (this.failTimer !== null) {
      clearTimeout(this.failTimer);
      this.failTimer = null;
    }
  }

  private assertOpen(): void {
    if (this.dead) {
      throw new DOMException("closed", "InvalidStateError");
    }
  }
}

// Lado do celular: captura e envia câmera e microfone só para o computador.
// Não entra na sala da chamada nem recebe o áudio dos outros.

import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  openCompanionChannel,
  type CompanionChannel,
} from "@/modules/messaging/companion/companion-channel";
import {
  COMPANION_CONTROL_CHANNEL,
  COMPANION_LOST_MS,
  COMPANION_POLL_MS,
  COMPANION_RECHECK_MS,
  companionUsageSchema,
  parseControlMessage,
  type CompanionEndReason,
  type CompanionMedia,
  type CompanionSignal,
  type CompanionUsage,
} from "@/modules/messaging/companion/companion-protocol";
import {
  endCompanionPairing,
  readCompanionState,
} from "@/modules/messaging/companion/companion-service";
import { resolveWebRtcIceServers } from "@/modules/messaging/messaging-schemas";
import { fetchTurnIceServersFromEdge } from "@/modules/messaging/voice-call/voice-call-diagnostics";
import {
  acquireCameraVideoStream,
  acquireVoiceMicrophoneStream,
  applyCameraVideoBitrateCap,
  stopMediaStream,
} from "@/modules/messaging/webrtc-media";

/** Um envio só, que o computador ainda recodifica: sobe acima do teto da sala. */
const CAMERA_MAX_BPS = 2_500_000;
const RESTART_AFTER_MS = 2_000;
const RESTART_EVERY_MS = 8_000;

export type CompanionGuestPhase =
  | "waiting"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended";

export type CompanionMediaErrorCode = "denied" | "missing" | "busy" | "unavailable";

export interface CompanionGuestSnapshot {
  phase: CompanionGuestPhase;
  cameraStream: MediaStream | null;
  microphoneStream: MediaStream | null;
  facing: CompanionMedia["facing"];
  usage: CompanionUsage | null;
  mediaError: { source: "camera" | "microphone"; code: CompanionMediaErrorCode } | null;
  /** A captura parou porque a tela saiu da frente. Só volta com um toque. */
  paused: boolean;
  endReason: CompanionEndReason | null;
}

export function classifyMediaError(error: unknown): CompanionMediaErrorCode {
  const cause = error instanceof Error && error.cause instanceof DOMException ? error.cause : null;
  switch (cause?.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "missing";
    case "NotReadableError":
    case "TrackStartError":
      return "busy";
    default:
      return "unavailable";
  }
}

export class CompanionGuest {
  private readonly deviceId = crypto.randomUUID();
  private phase: CompanionGuestPhase = "waiting";
  private endReason: CompanionEndReason | null = null;
  private channel: CompanionChannel | null = null;
  private pc: RTCPeerConnection | null = null;
  private control: RTCDataChannel | null = null;
  private cameraSender: RTCRtpSender | null = null;
  private microphoneSender: RTCRtpSender | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private offerSeq = 0;
  private answeredSeq = 0;
  private cameraStream: MediaStream | null = null;
  private microphoneStream: MediaStream | null = null;
  private facing: CompanionMedia["facing"] = "user";
  private usage: CompanionUsage | null = null;
  private mediaError: CompanionGuestSnapshot["mediaError"] = null;
  private paused = false;
  /** Muda a cada pedido: uma câmera que abre tarde demais é descartada. */
  private cameraRequest = 0;
  private microphoneRequest = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  private offerTimer: ReturnType<typeof setTimeout> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly options: {
      client: CoditSupabaseClient;
      sessionId: string;
      onChange: (snapshot: CompanionGuestSnapshot) => void;
    },
  ) {}

  get snapshot(): CompanionGuestSnapshot {
    return {
      phase: this.phase,
      cameraStream: this.cameraStream,
      microphoneStream: this.microphoneStream,
      facing: this.facing,
      usage: this.usage,
      mediaError: this.mediaError,
      paused: this.paused,
      endReason: this.endReason,
    };
  }

  start(): void {
    const { client, sessionId } = this.options;
    this.channel = openCompanionChannel({
      client,
      sessionId,
      self: "guest",
      onSignal: (signal) => this.handleSignal(signal),
      onReady: () => this.greet(),
    });
    document.addEventListener("visibilitychange", this.handleVisibility);
    window.addEventListener("online", this.handleOnline);
    this.schedulePoll();
    this.emit();
  }

  async setCamera(on: boolean): Promise<void> {
    const request = (this.cameraRequest += 1);
    if (!on || this.isEnded) {
      await this.adoptCamera(null);
      return;
    }
    await this.openCamera(request, this.facing);
  }

  /** Celular costuma recusar duas câmeras abertas: solta a atual antes da outra. */
  async flipCamera(): Promise<void> {
    if (!this.cameraStream || this.isEnded) {
      return;
    }
    const request = (this.cameraRequest += 1);
    const previous = this.facing;
    stopMediaStream(this.cameraStream);
    const next = previous === "user" ? "environment" : "user";
    if (!(await this.openCamera(request, next)) && request === this.cameraRequest) {
      await this.openCamera(request, previous);
    }
  }

  async setMicrophone(on: boolean): Promise<void> {
    const request = (this.microphoneRequest += 1);
    if (!on || this.isEnded) {
      await this.adoptMicrophone(null);
      return;
    }
    let stream: MediaStream;
    try {
      stream = await acquireVoiceMicrophoneStream();
    } catch (error) {
      if (request === this.microphoneRequest) {
        this.mediaError = { source: "microphone", code: classifyMediaError(error) };
        await this.adoptMicrophone(null);
      }
      return;
    }
    if (request !== this.microphoneRequest || this.isEnded) {
      stopMediaStream(stream);
      return;
    }
    this.mediaError = null;
    this.paused = false;
    await this.adoptMicrophone(stream);
  }

  close(): void {
    this.finish("closed");
  }

  private get isEnded(): boolean {
    return this.phase === "ended";
  }

  private emit(): void {
    this.options.onChange(this.snapshot);
  }

  private async openCamera(
    request: number,
    facing: CompanionMedia["facing"],
  ): Promise<boolean> {
    let stream: MediaStream;
    try {
      stream = await acquireCameraVideoStream(undefined, facing);
    } catch (error) {
      if (request === this.cameraRequest) {
        this.mediaError = { source: "camera", code: classifyMediaError(error) };
        await this.adoptCamera(null);
      }
      return false;
    }
    if (request !== this.cameraRequest || this.isEnded) {
      stopMediaStream(stream);
      return false;
    }
    this.facing = facing;
    this.mediaError = null;
    this.paused = false;
    await this.adoptCamera(stream);
    return true;
  }

  private async adoptCamera(stream: MediaStream | null): Promise<void> {
    const previous = this.cameraStream;
    this.cameraStream = stream;
    if (previous !== stream) {
      stopMediaStream(previous);
    }
    this.watchEnd(stream, () => this.cameraStream === stream, () => this.setCamera(false));
    this.announce();
    await this.cameraSender?.replaceTrack(stream?.getVideoTracks()[0] ?? null).catch(() => undefined);
  }

  private async adoptMicrophone(stream: MediaStream | null): Promise<void> {
    const previous = this.microphoneStream;
    this.microphoneStream = stream;
    if (previous !== stream) {
      stopMediaStream(previous);
    }
    this.watchEnd(stream, () => this.microphoneStream === stream, () => this.setMicrophone(false));
    this.announce();
    await this.microphoneSender
      ?.replaceTrack(stream?.getAudioTracks()[0] ?? null)
      .catch(() => undefined);
  }

  /** O sistema tirou o aparelho (ligação telefônica, outro app): mostra desligado. */
  private watchEnd(
    stream: MediaStream | null,
    isCurrent: () => boolean,
    turnOff: () => Promise<void>,
  ): void {
    stream?.getTracks()[0]?.addEventListener("ended", () => {
      if (isCurrent()) {
        void turnOff();
      }
    });
  }

  private announce(): void {
    if (this.control?.readyState === "open") {
      const media: CompanionMedia = {
        camera: this.cameraStream !== null,
        microphone: this.microphoneStream !== null,
        facing: this.facing,
      };
      this.control.send(JSON.stringify(media));
    }
    this.emit();
  }

  private greet(): void {
    if (this.phase === "waiting") {
      void this.channel?.send({ from: "guest", deviceId: this.deviceId, kind: "hello" });
      void this.refresh();
    }
  }

  private schedulePoll(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
    }
    this.pollTimer = setTimeout(
      () => {
        if (this.phase === "waiting") {
          this.greet();
        } else {
          void this.refresh();
        }
        this.schedulePoll();
      },
      this.phase === "waiting" ? COMPANION_POLL_MS : COMPANION_RECHECK_MS,
    );
  }

  private async refresh(): Promise<void> {
    const state = await readCompanionState(this.options.client, this.options.sessionId);
    if (!state || this.isEnded) {
      return;
    }
    if (state.status === "ended") {
      this.finish("expired");
    } else if (state.status === "approved" && this.phase === "waiting") {
      this.phase = "connecting";
      this.armLostTimer();
      this.schedulePoll();
      this.emit();
      await this.connect();
    }
  }

  private handleSignal(signal: CompanionSignal): void {
    if (signal.from !== "host" || this.isEnded) {
      return;
    }
    switch (signal.kind) {
      case "approved":
        // O aviso não basta: a mídia só sai depois de o servidor confirmar.
        void this.refresh();
        break;
      case "answer":
        void this.handleAnswer(signal.seq, signal.sdp);
        break;
      case "candidate":
        this.addCandidate(signal.candidate);
        break;
      case "bye":
        this.finish("remote");
        break;
    }
  }

  private addCandidate(candidate: RTCIceCandidateInit): void {
    if (this.pc?.remoteDescription) {
      void this.pc.addIceCandidate(candidate).catch(() => undefined);
    } else {
      this.pendingCandidates.push(candidate);
    }
  }

  private async connect(): Promise<void> {
    const { iceServers } = await fetchTurnIceServersFromEdge(
      this.options.client,
      resolveWebRtcIceServers(),
    );
    if (this.isEnded || this.pc) {
      return;
    }
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        void this.channel?.send({
          from: "guest",
          deviceId: this.deviceId,
          kind: "candidate",
          candidate: {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex,
          },
        });
      }
    };
    pc.onconnectionstatechange = () => this.handleConnectionState(pc.connectionState);

    // As duas vias já nascem negociadas: ligar, trocar ou desligar é só trocar a faixa.
    const audio = pc.addTransceiver("audio", { direction: "sendonly" }).sender;
    const video = pc.addTransceiver("video", { direction: "sendonly" }).sender;
    this.microphoneSender = audio;
    this.cameraSender = video;
    const control = pc.createDataChannel(COMPANION_CONTROL_CHANNEL);
    this.control = control;
    control.onopen = () => this.announce();
    control.onmessage = ({ data }) => {
      this.usage = parseControlMessage(companionUsageSchema, data) ?? this.usage;
      this.emit();
    };
    control.onclose = () => this.finish("remote");

    await audio.replaceTrack(this.microphoneStream?.getAudioTracks()[0] ?? null);
    await video.replaceTrack(this.cameraStream?.getVideoTracks()[0] ?? null);
    await this.sendOffer(false);
    await applyCameraVideoBitrateCap(video, CAMERA_MAX_BPS);
  }

  private async sendOffer(iceRestart: boolean): Promise<void> {
    const pc = this.pc;
    if (!pc || this.isEnded) {
      return;
    }
    const seq = (this.offerSeq += 1);
    try {
      await pc.setLocalDescription(await pc.createOffer({ iceRestart }));
    } catch {
      return;
    }
    this.repeatOffer(seq);
  }

  /** Reenvia a mesma oferta até o computador responder. */
  private repeatOffer(seq: number): void {
    if (this.offerTimer !== null) {
      clearTimeout(this.offerTimer);
      this.offerTimer = null;
    }
    const sdp = this.pc?.localDescription?.sdp;
    if (!sdp || this.isEnded || this.answeredSeq >= seq || this.offerSeq !== seq) {
      return;
    }
    void this.channel?.send({ from: "guest", deviceId: this.deviceId, kind: "offer", seq, sdp });
    this.offerTimer = setTimeout(() => this.repeatOffer(seq), COMPANION_POLL_MS);
  }

  private async handleAnswer(seq: number, sdp: string): Promise<void> {
    const pc = this.pc;
    if (!pc || seq !== this.offerSeq || seq <= this.answeredSeq) {
      return;
    }
    this.answeredSeq = seq;
    try {
      await pc.setRemoteDescription({ type: "answer", sdp });
      for (const candidate of this.pendingCandidates.splice(0)) {
        this.addCandidate(candidate);
      }
    } catch {
      this.scheduleRestart(RESTART_AFTER_MS);
    }
  }

  private handleConnectionState(state: RTCPeerConnectionState): void {
    if (this.isEnded) {
      return;
    }
    if (state === "connected") {
      this.phase = "connected";
      this.clearTimer("lostTimer");
      this.clearTimer("restartTimer");
      this.emit();
    } else if (state === "disconnected" || state === "failed") {
      if (this.phase === "connected") {
        this.phase = "reconnecting";
      }
      this.armLostTimer();
      this.scheduleRestart(state === "failed" ? 0 : RESTART_AFTER_MS);
      this.emit();
    }
  }

  private scheduleRestart(delayMs: number): void {
    this.clearTimer("restartTimer");
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.pc && !this.isEnded && this.pc.connectionState !== "connected") {
        void this.sendOffer(true);
        this.scheduleRestart(RESTART_EVERY_MS);
      }
    }, delayMs);
  }

  private readonly handleOnline = (): void => {
    if (this.pc && this.pc.connectionState !== "connected") {
      this.scheduleRestart(0);
    }
  };

  private readonly handleVisibility = (): void => {
    if (document.visibilityState === "visible") {
      if (this.phase === "waiting") {
        this.greet();
      }
      return;
    }
    if (this.cameraStream || this.microphoneStream) {
      this.paused = true;
      void this.setCamera(false);
      void this.setMicrophone(false);
    }
  };

  private armLostTimer(): void {
    this.lostTimer ??= setTimeout(
      () => this.finish(this.phase === "connecting" ? "failed" : "lost"),
      COMPANION_LOST_MS,
    );
  }

  private clearTimer(name: "pollTimer" | "lostTimer" | "offerTimer" | "restartTimer"): void {
    const timer = this[name];
    if (timer !== null) {
      clearTimeout(timer);
      this[name] = null;
    }
  }

  private finish(reason: CompanionEndReason): void {
    if (this.isEnded) {
      return;
    }
    const { channel, pc } = this;
    this.phase = "ended";
    this.endReason = reason;
    this.paused = false;
    for (const name of ["pollTimer", "lostTimer", "offerTimer", "restartTimer"] as const) {
      this.clearTimer(name);
    }
    document.removeEventListener("visibilitychange", this.handleVisibility);
    window.removeEventListener("online", this.handleOnline);

    this.cameraRequest += 1;
    this.microphoneRequest += 1;
    stopMediaStream(this.cameraStream);
    stopMediaStream(this.microphoneStream);
    this.cameraStream = null;
    this.microphoneStream = null;
    this.channel = null;
    this.pc = null;
    this.control = null;
    pc?.close();

    if (channel) {
      const goodbye =
        reason === "remote"
          ? Promise.resolve()
          : channel.send({ from: "guest", deviceId: this.deviceId, kind: "bye" });
      void goodbye.finally(() => channel.close());
    }
    void endCompanionPairing(this.options.client, this.options.sessionId);
    this.emit();
  }
}

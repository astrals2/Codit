// Lado do computador: mostra o código, aprova o celular e recebe a mídia dele.
// Só o computador participa da chamada; o celular é uma fonte da pessoa que já está lá.

import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  openCompanionChannel,
  type CompanionChannel,
} from "@/modules/messaging/companion/companion-channel";
import {
  buildCompanionUrl,
  COMPANION_CONTROL_CHANNEL,
  COMPANION_LOST_MS,
  COMPANION_POLL_MS,
  COMPANION_RECHECK_MS,
  companionMediaSchema,
  parseControlMessage,
  type CompanionEndReason,
  type CompanionMedia,
  type CompanionSignal,
  type CompanionUsage,
} from "@/modules/messaging/companion/companion-protocol";
import {
  approveCompanionPairing,
  CompanionError,
  createCompanionPairing,
  endCompanionPairing,
  readCompanionState,
  type CompanionErrorCode,
  type CompanionPairing,
} from "@/modules/messaging/companion/companion-service";
import { resolveShareOrigin } from "@/modules/social/public-project-link";

export type CompanionHostPhase =
  | "creating"
  | "waiting"
  | "requested"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended";

export interface CompanionHostSnapshot {
  phase: CompanionHostPhase;
  code: string | null;
  url: string | null;
  expiresAt: number | null;
  deviceLabel: string | null;
  camera: boolean;
  microphone: boolean;
  endReason: CompanionEndReason | null;
  errorCode: CompanionErrorCode | null;
}

export interface CompanionHostOptions {
  client: CoditSupabaseClient;
  conversationId: string;
  iceServers: () => RTCIceServer[];
  /** O celular ligou ou desligou uma fonte. */
  onMedia: (media: CompanionMedia, previous: CompanionMedia) => void;
  onChange: () => void;
  onEnded: (reason: CompanionEndReason) => void;
}

const NO_MEDIA: CompanionMedia = { camera: false, microphone: false, facing: "user" };

export class CompanionHost {
  private phase: CompanionHostPhase = "creating";
  private pairing: CompanionPairing | null = null;
  private expiresAt: number | null = null;
  private deviceLabel: string | null = null;
  /** O primeiro aparelho que se apresentou; sinais de qualquer outro são ignorados. */
  private deviceId: string | null = null;
  private endReason: CompanionEndReason | null = null;
  private errorCode: CompanionErrorCode | null = null;
  private channel: CompanionChannel | null = null;
  private pc: RTCPeerConnection | null = null;
  private control: RTCDataChannel | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private answeredSeq = -1;
  private offers: Promise<void> = Promise.resolve();
  private media: CompanionMedia = NO_MEDIA;
  private usage: CompanionUsage = { camera: false, microphone: false, muted: false };
  private remoteCamera: MediaStreamTrack | null = null;
  private remoteMicrophone: MediaStreamTrack | null = null;
  private microphoneSink: HTMLAudioElement | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: CompanionHostOptions) {}

  get snapshot(): CompanionHostSnapshot {
    const showsSecret = this.phase === "waiting" && this.pairing !== null;
    return {
      phase: this.phase,
      code: showsSecret ? this.pairing!.code : null,
      url: showsSecret
        ? buildCompanionUrl(
            this.pairing!.token,
            resolveShareOrigin(globalThis.location?.origin),
          )
        : null,
      expiresAt: this.phase === "waiting" || this.phase === "requested" ? this.expiresAt : null,
      deviceLabel: this.deviceLabel,
      camera: this.cameraTrack !== null,
      microphone: this.microphoneTrack !== null,
      endReason: this.endReason,
      errorCode: this.errorCode,
    };
  }

  /** Só existe com o pareamento aprovado, a ligação de pé e a câmera ligada no celular. */
  get cameraTrack(): MediaStreamTrack | null {
    return this.isLinked && this.media.camera ? this.remoteCamera : null;
  }

  get microphoneTrack(): MediaStreamTrack | null {
    return this.isLinked && this.media.microphone ? this.remoteMicrophone : null;
  }

  get facing(): CompanionMedia["facing"] {
    return this.media.facing;
  }

  private get isLinked(): boolean {
    return this.phase === "connected" || this.phase === "reconnecting";
  }

  private get isApproved(): boolean {
    return this.phase === "connecting" || this.isLinked;
  }

  async start(): Promise<void> {
    const { client, conversationId } = this.options;
    let pairing: CompanionPairing;
    try {
      pairing = await createCompanionPairing(client, conversationId);
    } catch (error) {
      this.errorCode = error instanceof CompanionError ? error.code : "unavailable";
      this.finish("failed");
      return;
    }
    if (this.phase === "ended") {
      void endCompanionPairing(client, pairing.id);
      return;
    }
    this.pairing = pairing;
    this.expiresAt = pairing.expiresAt;
    this.phase = "waiting";
    this.channel = openCompanionChannel({
      client,
      sessionId: pairing.id,
      self: "host",
      onSignal: (signal) => this.handleSignal(signal),
      onReady: () => void this.refresh(),
    });
    this.schedulePoll();
    this.options.onChange();
  }

  async approve(): Promise<boolean> {
    const pairing = this.pairing;
    if (!pairing || this.phase !== "requested") {
      return false;
    }
    let approved: boolean;
    try {
      approved = await approveCompanionPairing(this.options.client, pairing);
    } catch (error) {
      this.errorCode = error instanceof CompanionError ? error.code : "unavailable";
      this.options.onChange();
      return false;
    }
    if (this.phase !== "requested") {
      return false;
    }
    if (!approved) {
      this.finish("expired");
      return false;
    }
    this.errorCode = null;
    this.phase = "connecting";
    this.armLostTimer();
    this.schedulePoll();
    void this.channel?.send({ from: "host", kind: "approved" });
    this.options.onChange();
    return true;
  }

  /** Conta ao celular o que está indo para a chamada. */
  reportUsage(usage: CompanionUsage): void {
    const changed =
      usage.camera !== this.usage.camera ||
      usage.microphone !== this.usage.microphone ||
      usage.muted !== this.usage.muted;
    if (changed) {
      this.usage = usage;
      this.sendUsage();
    }
  }

  close(): void {
    this.finish("closed");
  }

  private sendUsage(): void {
    if (this.control?.readyState === "open") {
      this.control.send(JSON.stringify(this.usage));
    }
  }

  private schedulePoll(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
    }
    this.pollTimer = setTimeout(
      () => {
        void this.refresh().finally(() => {
          if (this.phase !== "ended") {
            this.schedulePoll();
          }
        });
      },
      this.isApproved ? COMPANION_RECHECK_MS : COMPANION_POLL_MS,
    );
  }

  private async refresh(deviceId: string | null = null): Promise<void> {
    const { pairing } = this;
    if (!pairing || this.phase === "ended") {
      return;
    }
    const state = await readCompanionState(this.options.client, pairing.id);
    // `await` acima: a pessoa pode ter encerrado enquanto o servidor respondia.
    if (!state || (this.phase as CompanionHostPhase) === "ended") {
      return;
    }
    if (state.status === "ended") {
      this.finish(this.phase === "waiting" || this.isApproved ? "expired" : "remote");
      return;
    }
    if (state.status === "requested") {
      if (deviceId) {
        this.deviceId ??= deviceId;
      }
      if (this.phase === "waiting") {
        this.phase = "requested";
        this.deviceLabel = state.deviceLabel;
        this.expiresAt = state.expiresAt;
        this.options.onChange();
      }
    }
  }

  private handleSignal(signal: CompanionSignal): void {
    if (signal.from !== "guest" || this.phase === "ended") {
      return;
    }
    if (signal.kind === "hello") {
      if (!this.isApproved) {
        void this.refresh(signal.deviceId);
      }
      return;
    }
    if (this.deviceId !== null && signal.deviceId !== this.deviceId) {
      return;
    }
    if (signal.kind === "bye") {
      // Antes de alguém usar o código, não há aparelho que possa encerrar.
      if (this.phase !== "waiting") {
        this.finish("remote");
      }
      return;
    }
    if (!this.isApproved) {
      return;
    }
    if (signal.kind === "offer") {
      this.deviceId ??= signal.deviceId;
      this.offers = this.offers
        .then(() => this.answer(signal.seq, signal.sdp))
        // O celular repete a oferta enquanto não tiver resposta.
        .catch(() => undefined);
    } else if (signal.kind === "candidate") {
      this.addCandidate(signal.candidate);
    }
  }

  private addCandidate(candidate: RTCIceCandidateInit): void {
    if (this.pc?.remoteDescription) {
      void this.pc.addIceCandidate(candidate).catch(() => undefined);
    } else {
      this.pendingCandidates.push(candidate);
    }
  }

  private async answer(seq: number, sdp: string): Promise<void> {
    if (!this.isApproved || seq < this.answeredSeq) {
      return;
    }
    const pc = this.pc ?? this.createPeer();
    if (seq > this.answeredSeq) {
      await pc.setRemoteDescription({ type: "offer", sdp });
      for (const candidate of this.pendingCandidates.splice(0)) {
        this.addCandidate(candidate);
      }
      await pc.setLocalDescription();
      this.answeredSeq = seq;
    }
    if (pc.localDescription?.type === "answer") {
      await this.channel?.send({
        from: "host",
        kind: "answer",
        seq,
        sdp: pc.localDescription.sdp,
      });
    }
  }

  private createPeer(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: this.options.iceServers() });
    this.pc = pc;
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        void this.channel?.send({
          from: "host",
          kind: "candidate",
          candidate: {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex,
          },
        });
      }
    };
    pc.ontrack = ({ track }) => {
      if (track.kind === "video") {
        this.remoteCamera ??= track;
      } else if (!this.remoteMicrophone) {
        this.remoteMicrophone = track;
        // O Chromium só entrega uma faixa remota ao Web Audio se um elemento a
        // consumir. Fica mudo: a voz da própria pessoa nunca sai no alto-falante.
        this.microphoneSink = new Audio();
        this.microphoneSink.muted = true;
        this.microphoneSink.srcObject = new MediaStream([track]);
        void this.microphoneSink.play().catch(() => undefined);
      }
    };
    pc.ondatachannel = ({ channel }) => {
      if (channel.label !== COMPANION_CONTROL_CHANNEL || this.control) {
        return;
      }
      this.control = channel;
      channel.onopen = () => this.sendUsage();
      channel.onmessage = ({ data }) => this.handleControl(data);
      channel.onclose = () => this.finish("remote");
      this.sendUsage();
    };
    pc.onconnectionstatechange = () => this.handleConnectionState(pc.connectionState);
    return pc;
  }

  private handleControl(data: unknown): void {
    const media = parseControlMessage(companionMediaSchema, data);
    if (!media || !this.isApproved) {
      return;
    }
    const previous = this.media;
    this.media = media;
    if (this.isLinked) {
      this.options.onMedia(media, previous);
    }
    this.options.onChange();
  }

  private handleConnectionState(state: RTCPeerConnectionState): void {
    if (!this.isApproved) {
      return;
    }
    if (state === "connected") {
      const isFirst = this.phase === "connecting";
      this.phase = "connected";
      this.clearLostTimer();
      if (isFirst) {
        // O estado pode ter chegado antes do aviso de conexão.
        this.options.onMedia(this.media, NO_MEDIA);
      }
      this.options.onChange();
    } else if ((state === "disconnected" || state === "failed") && this.isLinked) {
      this.phase = "reconnecting";
      this.armLostTimer();
      this.options.onChange();
    }
  }

  private armLostTimer(): void {
    this.lostTimer ??= setTimeout(
      () => this.finish(this.phase === "connecting" ? "failed" : "lost"),
      COMPANION_LOST_MS,
    );
  }

  private clearLostTimer(): void {
    if (this.lostTimer !== null) {
      clearTimeout(this.lostTimer);
      this.lostTimer = null;
    }
  }

  private finish(reason: CompanionEndReason): void {
    if (this.phase === "ended") {
      return;
    }
    const { channel, pairing, pc } = this;
    this.phase = "ended";
    this.endReason = reason;
    this.clearLostTimer();
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.pairing = null;
    this.channel = null;
    this.pc = null;
    this.control = null;
    this.media = NO_MEDIA;

    if (this.microphoneSink) {
      this.microphoneSink.srcObject = null;
      this.microphoneSink = null;
    }
    this.remoteCamera?.stop();
    this.remoteMicrophone?.stop();
    this.remoteCamera = null;
    this.remoteMicrophone = null;
    pc?.close();

    if (channel) {
      const goodbye =
        reason === "remote" ? Promise.resolve() : channel.send({ from: "host", kind: "bye" });
      void goodbye.finally(() => channel.close());
    }
    if (pairing) {
      void endCompanionPairing(this.options.client, pairing.id);
    }
    this.options.onEnded(reason);
    this.options.onChange();
  }
}

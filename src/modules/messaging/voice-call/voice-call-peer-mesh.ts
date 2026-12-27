import type { CallSignalEnvelope } from "@/modules/messaging/messaging-schemas";
import { MediaWindowReader } from "@/modules/messaging/voice-call/media-window";
import {
  isPolitePeer,
  DROPPED_ROUTE_RETRY_MS,
  NEGOTIATION_MAX_ATTEMPTS,
  NEGOTIATION_SLOW_RETRY_MS,
  NEGOTIATION_WATCHDOG_MS,
  ROLLBACK_SETTLE_MAX_MS,
  ROLLBACK_SETTLE_STEP_MS,
  type PeerConnectionEntry,
} from "@/modules/messaging/voice-call/voice-call-types";

export function createPeerConnectionEntry(params: {
  iceServers: RTCIceServer[];
  localUserId: string;
  localSessionId: string;
  remoteUserId: string;
  remoteSessionId: string;
}): PeerConnectionEntry {
  const pc = new RTCPeerConnection({ iceServers: params.iceServers });
  return {
    remoteUserId: params.remoteUserId,
    remoteSessionId: params.remoteSessionId,
    pc,
    makingOffer: false,
    offeredAt: 0,
    routeFoundAt: 0,
    isRollingBack: false,
    ignoreOffer: false,
    polite: isPolitePeer(
      `${params.localUserId}:${params.localSessionId}`,
      `${params.remoteUserId}:${params.remoteSessionId}`,
    ),
    pendingCandidates: [],
    audioSender: null,
    audioTransceiver: null,
    cameraSender: null,
    screenSender: null,
    remoteAudioStream: null,
    remoteCameraStream: null,
    remoteScreenStream: null,
    expectedCameraStreamId: null,
    expectedScreenStreamId: null,
    watchdogTimer: null,
    negotiationAttempts: 0,
    lastRecoveryAt: 0,
    createdAt: Date.now(),
    connectedAt: null,
    everConnected: false,
    everFailed: false,
    watchdogExhausted: false,
    lastDiagnostics: null,
    mediaWindow: new MediaWindowReader(),
  };
}

function readDtlsFingerprint(sdp: string | undefined): string | null {
  return sdp?.match(/a=fingerprint:(\S+ \S+)/)?.[1] ?? null;
}

/**
 * Cada RTCPeerConnection tem o próprio certificado DTLS. Se o que chegou não é o
 * já conhecido, o outro lado recriou a conexão e a daqui não serve mais.
 */
export function isFromNewConnection(
  pc: RTCPeerConnection,
  incomingSdp: string,
): boolean {
  const known = readDtlsFingerprint(pc.remoteDescription?.sdp);
  const next = readDtlsFingerprint(incomingSdp);
  return known !== null && next !== null && known !== next;
}

/** Colisão de ofertas: espera a nossa assentar antes de o navegador desfazê-la. */
export async function settleBeforeRollback(
  entry: PeerConnectionEntry,
): Promise<void> {
  const isSettled = () =>
    entry.pc.signalingState === "closed" ||
    (!entry.makingOffer &&
      (entry.routeFoundAt >= entry.offeredAt ||
        Date.now() - entry.offeredAt >= ROLLBACK_SETTLE_MAX_MS));
  entry.isRollingBack = true;
  while (!isSettled()) {
    await new Promise((resolve) =>
      setTimeout(resolve, ROLLBACK_SETTLE_STEP_MS),
    );
  }
  entry.isRollingBack = false;
}

interface OfferParams {
  entry: PeerConnectionEntry;
  isDisposed: () => boolean;
  conversationId: string;
  localUserId: string;
  localSessionId: string;
  getVideoTrackMeta: () => {
    cameraStreamId: string | null;
    screenStreamId: string | null;
  };
  sendSignal: (signal: CallSignalEnvelope) => Promise<void>;
}

/** Envia (ou reenvia, se ela se perdeu) a oferta que espera resposta. */
export async function sendPendingOffer(params: OfferParams): Promise<void> {
  const { pc, remoteUserId, remoteSessionId } = params.entry;
  if (params.isDisposed() || pc.localDescription?.type !== "offer") {
    return;
  }
  await params.sendSignal({
    conversationId: params.conversationId,
    fromUserId: params.localUserId,
    toUserId: remoteUserId,
    fromSessionId: params.localSessionId,
    toSessionId: remoteSessionId,
    kind: "offer",
    sdp: {
      type: "offer",
      sdp: pc.localDescription.sdp,
    },
    videoTrackMeta: params.getVideoTrackMeta(),
  });
}

export async function renegotiatePeerConnection(
  params: OfferParams,
): Promise<void> {
  const { entry, isDisposed } = params;
  const { pc } = entry;
  if (
    isDisposed() ||
    pc.signalingState === "closed" ||
    pc.signalingState !== "stable" ||
    entry.makingOffer
  ) {
    return;
  }

  try {
    entry.makingOffer = true;
    await pc.setLocalDescription();
    entry.offeredAt = Date.now();
  } catch {
    // Erros transitórios de negociação são reavaliados no próximo ciclo.
  } finally {
    entry.makingOffer = false;
  }
  await sendPendingOffer(params);
}

export function schedulePeerNegotiationWatchdog(
  entry: PeerConnectionEntry,
  onTick: (target: PeerConnectionEntry) => Promise<void>,
): void {
  if (entry.watchdogTimer !== null) {
    clearTimeout(entry.watchdogTimer);
  }
  const hasJustDropped =
    entry.pc.connectionState === "disconnected" &&
    entry.negotiationAttempts === 0;
  const baseDelay = hasJustDropped
    ? DROPPED_ROUTE_RETRY_MS
    : entry.negotiationAttempts >= NEGOTIATION_MAX_ATTEMPTS
      ? NEGOTIATION_SLOW_RETRY_MS
      : NEGOTIATION_WATCHDOG_MS;
  // Jitter evita que os dois lados refaçam a offer no mesmo instante.
  const delay = baseDelay + Math.floor(Math.random() * 2_000);
  entry.watchdogTimer = setTimeout(() => {
    entry.watchdogTimer = null;
    void onTick(entry);
  }, delay);
}

export async function executePeerNegotiationWatchdog(params: {
  entry: PeerConnectionEntry;
  isDisposed: () => boolean;
  isCurrentEntry: () => boolean;
  onRestart: () => void;
  onExhausted: (entry: PeerConnectionEntry) => void;
  renegotiate: (entry: PeerConnectionEntry) => Promise<void>;
  recreate: (entry: PeerConnectionEntry) => void;
  reschedule: (entry: PeerConnectionEntry) => void;
}): Promise<void> {
  const { entry } = params;
  const { pc } = entry;
  if (
    params.isDisposed() ||
    !params.isCurrentEntry() ||
    pc.signalingState === "closed" ||
    pc.connectionState === "connected"
  ) {
    return;
  }
  if (
    entry.negotiationAttempts >= NEGOTIATION_MAX_ATTEMPTS &&
    !entry.watchdogExhausted
  ) {
    entry.watchdogExhausted = true;
    params.onExhausted(entry);
  }
  entry.negotiationAttempts += 1;
  params.onRestart();

  if (
    pc.connectionState === "new" &&
    pc.signalingState === "stable" &&
    pc.remoteDescription
  ) {
    // Os dois lados se acertaram e nem assim ela começou a conectar: travou no
    // navegador, e refazer a rota da mesma conexão não resolve.
    params.recreate(entry);
    return;
  }

  try {
    if (pc.signalingState === "have-local-offer") {
      // A offer anterior se perdeu: desfaz e manda de novo.
      await pc.setLocalDescription({ type: "rollback" });
    }
    if (pc.signalingState === "stable") {
      if (pc.remoteDescription) {
        // Dispara onnegotiationneeded -> renegotiatePeer com ICE restart.
        pc.restartIce();
      } else {
        await params.renegotiate(entry);
      }
    }
  } catch {
    // Tenta de novo no próximo ciclo do watchdog.
  }

  params.reschedule(entry);
}

export function teardownPeerEntry(entry: PeerConnectionEntry): void {
  if (entry.watchdogTimer !== null) {
    clearTimeout(entry.watchdogTimer);
    entry.watchdogTimer = null;
  }

  try {
    entry.pc.onnegotiationneeded = null;
    entry.pc.onicecandidate = null;
    entry.pc.ontrack = null;
    entry.pc.oniceconnectionstatechange = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.close();
  } catch {
    // noop
  }
}

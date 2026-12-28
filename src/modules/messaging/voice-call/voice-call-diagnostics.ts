import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  classifyTurnInvokeError,
  type CallLocalProtocol,
  type CallRelayProtocol,
  type CallSessionSummaryInput,
  type TurnFetchStatus,
} from "@/modules/messaging/call-telemetry";
import { parseIceServersPayload } from "@/modules/messaging/messaging-schemas";
import type { PeerMediaWindow } from "@/modules/messaging/voice-call/media-window";
import type {
  CallCandidateType,
  PeerCallDiagnostics,
  PeerConnectionEntry,
} from "@/modules/messaging/voice-call/voice-call-types";

function normalizeCandidateType(raw: unknown): CallCandidateType {
  if (
    raw === "host" ||
    raw === "srflx" ||
    raw === "prflx" ||
    raw === "relay"
  ) {
    return raw;
  }
  return "unknown";
}

function normalizeLocalProtocol(raw: unknown): CallLocalProtocol {
  if (typeof raw !== "string") {
    return "unknown";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "udp" || normalized === "tcp") {
    return normalized;
  }
  return "unknown";
}

function normalizeRelayProtocol(raw: unknown): CallRelayProtocol {
  if (typeof raw !== "string") {
    return "unknown";
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "udp" || normalized === "tcp" || normalized === "tls") {
    return normalized;
  }
  return "unknown";
}

export function countTurnIceServers(
  servers: ReadonlyArray<RTCIceServer>,
): number {
  let count = 0;
  for (const server of servers) {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    if (urls.some((url) => /^turns?:/i.test(url.trim()))) {
      count += 1;
    }
  }
  return count;
}

export function hasTurnIceServerConfigured(
  servers: ReadonlyArray<RTCIceServer>,
): boolean {
  return countTurnIceServers(servers) > 0;
}

function toReportList(
  stats: Iterable<Record<string, unknown>> | RTCStatsReport,
): Array<Record<string, unknown>> {
  const reports: Array<Record<string, unknown>> = [];
  if (typeof (stats as RTCStatsReport).forEach === "function") {
    (stats as RTCStatsReport).forEach((entry) => {
      if (entry && typeof entry === "object") {
        reports.push(entry as Record<string, unknown>);
      }
    });
  } else {
    for (const entry of stats as Iterable<Record<string, unknown>>) {
      if (entry && typeof entry === "object") {
        reports.push(entry);
      }
    }
  }
  return reports;
}

/** Lê a mídia desde a leitura anterior desta mesma conexão. */
export function readPeerMediaWindow(
  entry: PeerConnectionEntry,
  stats: Iterable<Record<string, unknown>> | RTCStatsReport,
  now = Date.now(),
): PeerMediaWindow | null {
  const screenTrackIds = new Set(
    [entry.screenSender?.track?.id, entry.remoteScreenStream?.getVideoTracks()[0]?.id].filter(
      (id): id is string => typeof id === "string",
    ),
  );
  const capBpsByTrack = new Map<string, number>();
  for (const sender of [entry.cameraSender, entry.screenSender]) {
    const cap = sender?.getParameters?.().encodings?.[0]?.maxBitrate;
    if (sender?.track && typeof cap === "number") capBpsByTrack.set(sender.track.id, cap);
  }
  return entry.mediaWindow.read(toReportList(stats), now, { screenTrackIds, capBpsByTrack });
}

export function extractPeerDiagnosticsFromStats(
  stats: Iterable<Record<string, unknown>> | RTCStatsReport,
  meta: {
    remoteUserId: string;
    remoteLabel: string;
    iceConnectionState: string;
    connectionState: string;
    connectMs?: number | null;
  },
): PeerCallDiagnostics {
  const reports = toReportList(stats);

  const byId = new Map<string, Record<string, unknown>>();
  for (const r of reports) {
    if (typeof r.id === "string") {
      byId.set(r.id, r);
    }
  }

  let selectedPair: Record<string, unknown> | null = null;
  for (const r of reports) {
    if (r.type === "transport" && typeof r.selectedCandidatePairId === "string") {
      selectedPair = byId.get(r.selectedCandidatePairId) ?? null;
      if (selectedPair) {
        break;
      }
    }
  }
  if (!selectedPair) {
    selectedPair =
      reports.find(
        (r) =>
          r.type === "candidate-pair" &&
          r.nominated === true &&
          r.state === "succeeded",
      ) ??
      reports.find(
        (r) => r.type === "candidate-pair" && r.state === "succeeded",
      ) ??
      null;
  }

  const localCandidate =
    selectedPair && typeof selectedPair.localCandidateId === "string"
      ? (byId.get(selectedPair.localCandidateId) ?? null)
      : null;
  const remoteCandidate =
    selectedPair && typeof selectedPair.remoteCandidateId === "string"
      ? (byId.get(selectedPair.remoteCandidateId) ?? null)
      : null;

  const localType = normalizeCandidateType(localCandidate?.candidateType);
  const remoteType = normalizeCandidateType(remoteCandidate?.candidateType);
  const candidateType: CallCandidateType =
    localType !== "unknown" ? localType : remoteType;
  const usingTurn = localType === "relay" || remoteType === "relay";
  const localProtocol = normalizeLocalProtocol(localCandidate?.protocol);
  const localRelayProto = normalizeRelayProtocol(localCandidate?.relayProtocol);
  const remoteRelayProto = normalizeRelayProtocol(
    remoteCandidate?.relayProtocol,
  );
  const relayProtocol: CallRelayProtocol =
    localRelayProto !== "unknown" ? localRelayProto : remoteRelayProto;

  const rawRtt = selectedPair?.currentRoundTripTime;
  const rttMs =
    typeof rawRtt === "number" && Number.isFinite(rawRtt) && rawRtt >= 0
      ? Math.round(rawRtt * 1000)
      : null;

  let totalLost = 0;
  let totalReceived = 0;
  let hasInboundStats = false;
  let maxJitterMs: number | null = null;
  for (const r of reports) {
    if (r.type === "inbound-rtp") {
      const lost =
        typeof r.packetsLost === "number" && Number.isFinite(r.packetsLost)
          ? Math.max(0, r.packetsLost)
          : 0;
      const received =
        typeof r.packetsReceived === "number" &&
        Number.isFinite(r.packetsReceived)
          ? Math.max(0, r.packetsReceived)
          : 0;
      if (
        typeof r.packetsLost === "number" ||
        typeof r.packetsReceived === "number"
      ) {
        hasInboundStats = true;
        totalLost += lost;
        totalReceived += received;
      }
      if (
        typeof r.jitter === "number" &&
        Number.isFinite(r.jitter) &&
        r.jitter >= 0
      ) {
        const candidateJitterMs = Math.round(r.jitter * 10000) / 10;
        if (maxJitterMs === null || candidateJitterMs > maxJitterMs) {
          maxJitterMs = candidateJitterMs;
        }
      }
    }
  }

  const totalPackets = totalLost + totalReceived;
  const packetLossPct =
    hasInboundStats && totalPackets > 0
      ? Math.round((totalLost / totalPackets) * 1000) / 10
      : hasInboundStats
        ? 0
        : null;

  return {
    remoteUserId: meta.remoteUserId,
    remoteLabel: meta.remoteLabel,
    iceConnectionState: meta.iceConnectionState,
    connectionState: meta.connectionState,
    candidateType,
    usingTurn,
    localProtocol,
    relayProtocol,
    packetsLost: hasInboundStats ? totalLost : null,
    packetLossPct,
    rttMs,
    jitterMs: maxJitterMs,
    connectMs:
      typeof meta.connectMs === "number" && Number.isFinite(meta.connectMs)
        ? Math.max(0, Math.round(meta.connectMs))
        : null,
  };
}

export function buildFallbackPeerDiagnostics(meta: {
  remoteUserId: string;
  remoteLabel: string;
  iceConnectionState: string;
  connectionState: string;
  connectMs: number | null;
}): PeerCallDiagnostics {
  return {
    remoteUserId: meta.remoteUserId,
    remoteLabel: meta.remoteLabel,
    iceConnectionState: meta.iceConnectionState,
    connectionState: meta.connectionState,
    candidateType: "unknown",
    usingTurn: false,
    localProtocol: "unknown",
    relayProtocol: "unknown",
    packetsLost: null,
    packetLossPct: null,
    rttMs: null,
    jitterMs: null,
    connectMs: meta.connectMs,
  };
}

export function computeCallFailureHint(
  hasTurnConfigured: boolean,
  peers: ReadonlyArray<PeerCallDiagnostics>,
): string | null {
  const failedPeer = peers.find(
    (p) =>
      p.iceConnectionState === "failed" || p.connectionState === "failed",
  );
  if (failedPeer) {
    if (!hasTurnConfigured) {
      return "ICE falhou sem servidor TURN configurado (possível bloqueio de NAT/firewall).";
    }
    if (!failedPeer.usingTurn) {
      return "ICE falhou sem conseguir negociar candidato TURN/relay.";
    }
    return "Conexão falhou mesmo com TURN ativo (instabilidade de rede ou credencial TURN expirada).";
  }
  const disconnectedPeer = peers.find(
    (p) =>
      p.iceConnectionState === "disconnected" ||
      p.connectionState === "disconnected",
  );
  if (disconnectedPeer) {
    return "Conexão ICE instável ou temporariamente desconectada.";
  }
  return null;
}

export async function fetchTurnIceServersFromEdge(
  client: CoditSupabaseClient,
  existingIceServers: ReadonlyArray<RTCIceServer>,
  timeoutMs = 4_000,
): Promise<{
  iceServers: RTCIceServer[];
  turnServerCount: number;
  turnFetchStatus: TurnFetchStatus;
  failed: boolean;
}> {
  const currentCount = countTurnIceServers(existingIceServers);
  if (!client.functions || typeof client.functions.invoke !== "function") {
    return {
      iceServers: [...existingIceServers],
      turnServerCount: currentCount,
      turnFetchStatus: "not_configured",
      failed: false,
    };
  }

  try {
    const request = client.functions.invoke("turn-credentials", {
      method: "POST",
      body: {},
    });
    let timedOut = false;
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => {
        timedOut = true;
        resolve(null);
      }, timeoutMs),
    );
    const result = await Promise.race([request, timeout]);
    if (timedOut || !result) {
      return {
        iceServers: [...existingIceServers],
        turnServerCount: currentCount,
        turnFetchStatus: "timeout",
        failed: true,
      };
    }
    if (result.error) {
      return {
        iceServers: [...existingIceServers],
        turnServerCount: currentCount,
        turnFetchStatus: classifyTurnInvokeError(result.error),
        failed: true,
      };
    }
    const servers = parseIceServersPayload(result.data);
    if (servers && servers.length > 0) {
      const merged = [...existingIceServers, ...servers];
      const count = countTurnIceServers(merged);
      if (count > 0) {
        return {
          iceServers: merged,
          turnServerCount: count,
          turnFetchStatus: "ok",
          failed: false,
        };
      }
      return {
        iceServers: merged,
        turnServerCount: count,
        turnFetchStatus: "empty",
        failed: true,
      };
    }
    return {
      iceServers: [...existingIceServers],
      turnServerCount: currentCount,
      turnFetchStatus: "empty",
      failed: true,
    };
  } catch (err) {
    return {
      iceServers: [...existingIceServers],
      turnServerCount: currentCount,
      turnFetchStatus: classifyTurnInvokeError(err),
      failed: true,
    };
  }
}

export function buildCallSessionSummaryPayload(input: {
  isGroup: boolean;
  maxPeers: number;
  connectedPeers: number;
  failedPeers: number;
  startedAt: number;
  iceServers: ReadonlyArray<RTCIceServer>;
  turnFetchStatus: TurnFetchStatus;
  turnServerCount: number;
  snapshots: ReadonlyArray<PeerCallDiagnostics>;
  watchdogRestarts: number;
  watchdogExhausted: number;
  signalSendFailures: number;
  signalingErrors: number;
  cameraUsed: boolean;
  screenShareUsed: boolean;
}): CallSessionSummaryInput {
  let relayPeerCount = 0;
  let srflxPeerCount = 0;
  let hostPeerCount = 0;
  let prflxPeerCount = 0;
  let unknownCandidatePeerCount = 0;
  let anyUsingTurn = false;
  const relayProtocols: CallRelayProtocol[] = [];
  let connectSum = 0;
  let connectCount = 0;
  let maxRttMs: number | null = null;
  let maxPacketLossPct: number | null = null;
  let maxJitterMs: number | null = null;

  for (const snap of input.snapshots) {
    if (snap.usingTurn) {
      anyUsingTurn = true;
    }
    switch (snap.candidateType) {
      case "relay":
        relayPeerCount += 1;
        break;
      case "srflx":
        srflxPeerCount += 1;
        break;
      case "host":
        hostPeerCount += 1;
        break;
      case "prflx":
        prflxPeerCount += 1;
        break;
      default:
        unknownCandidatePeerCount += 1;
        break;
    }
    if (snap.relayProtocol !== "unknown") {
      relayProtocols.push(snap.relayProtocol);
    }
    if (snap.connectMs !== null) {
      connectSum += snap.connectMs;
      connectCount += 1;
    }
    if (snap.rttMs !== null && (maxRttMs === null || snap.rttMs > maxRttMs)) {
      maxRttMs = snap.rttMs;
    }
    if (
      snap.packetLossPct !== null &&
      (maxPacketLossPct === null || snap.packetLossPct > maxPacketLossPct)
    ) {
      maxPacketLossPct = snap.packetLossPct;
    }
    if (
      snap.jitterMs !== null &&
      (maxJitterMs === null || snap.jitterMs > maxJitterMs)
    ) {
      maxJitterMs = snap.jitterMs;
    }
  }

  const durationSeconds = Math.max(
    0,
    Math.round((Date.now() - input.startedAt) / 1000),
  );

  return {
    isGroup: input.isGroup,
    maxPeers: input.maxPeers,
    connectedPeers: input.connectedPeers,
    failedPeers: input.failedPeers,
    durationSeconds,
    hasTurnConfigured: hasTurnIceServerConfigured(input.iceServers),
    turnFetchStatus: input.turnFetchStatus,
    turnServerCount: input.turnServerCount,
    anyUsingTurn,
    relayPeerCount,
    srflxPeerCount,
    hostPeerCount,
    prflxPeerCount,
    unknownCandidatePeerCount,
    relayProtocols,
    avgConnectMs:
      connectCount > 0 ? Math.round(connectSum / connectCount) : null,
    maxRttMs,
    maxPacketLossPct,
    maxJitterMs,
    watchdogRestarts: input.watchdogRestarts,
    watchdogExhausted: input.watchdogExhausted,
    signalSendFailures: input.signalSendFailures,
    signalingErrors: input.signalingErrors,
    cameraUsed: input.cameraUsed,
    screenShareUsed: input.screenShareUsed,
  };
}

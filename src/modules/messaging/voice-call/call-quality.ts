import type { PeerCallDiagnostics } from "@/modules/messaging/voice-call/voice-call-types";

export type CallQualityLevel = "good" | "unstable" | "weak";
export type CallQualityReason =
  | "reconnecting"
  | "loss"
  | "latency"
  | "jitter"
  | "freezes"
  | "bandwidth"
  | "cpu";

export interface CallQuality {
  level: CallQualityLevel;
  reasons: CallQualityReason[];
}

const DOWN = new Set(["failed", "disconnected"]);

/** Resume a pior conexão da chamada. `null` enquanto ninguém conectou. */
export function classifyCallQuality(peers: readonly PeerCallDiagnostics[]): CallQuality | null {
  const weak = new Set<CallQualityReason>();
  const unstable = new Set<CallQualityReason>();
  let hasData = false;

  function grade(value: number | null, reason: CallQualityReason, warn: number, bad: number) {
    if (value === null) return;
    if (value >= bad) weak.add(reason);
    else if (value >= warn) unstable.add(reason);
  }

  for (const peer of peers) {
    if (DOWN.has(peer.connectionState) || DOWN.has(peer.iceConnectionState)) {
      hasData = true;
      weak.add("reconnecting");
      continue;
    }
    if (peer.connectionState !== "connected") continue;
    hasData = true;
    const media = peer.media;
    const losses = [media?.sendLossPct, media?.receiveLossPct].filter(
      (value): value is number => typeof value === "number",
    );
    grade(losses.length > 0 ? Math.max(...losses) : null, "loss", 3, 8);
    grade(peer.rttMs, "latency", 300, 600);
    grade(peer.jitterMs, "jitter", 50, 120);
    grade(media?.received.reduce((sum, flow) => sum + flow.freezes, 0) ?? null, "freezes", 1, 3);
    for (const flow of media?.sent ?? []) {
      if (flow.limitation === "cpu" || flow.limitation === "bandwidth") {
        unstable.add(flow.limitation);
      }
    }
  }

  if (!hasData) return null;
  if (weak.size > 0) return { level: "weak", reasons: [...weak] };
  if (unstable.size > 0) return { level: "unstable", reasons: [...unstable] };
  return { level: "good", reasons: [] };
}

/** Texto para suporte: sem nome, ID, endereço IP, SDP ou credencial. */
export function buildDiagnosticsExport(
  peers: readonly PeerCallDiagnostics[],
  details: { hasTurnConfigured: boolean; preset: string | null },
): string {
  return JSON.stringify(
    {
      turnConfigured: details.hasTurnConfigured,
      preset: details.preset,
      quality: classifyCallQuality(peers),
      peers: peers.map((peer, index) => ({
        peer: index + 1,
        ice: peer.iceConnectionState,
        connection: peer.connectionState,
        candidateType: peer.candidateType,
        usingTurn: peer.usingTurn,
        localProtocol: peer.localProtocol,
        relayProtocol: peer.relayProtocol,
        rttMs: peer.rttMs,
        jitterMs: peer.jitterMs,
        connectMs: peer.connectMs,
        media: peer.media ?? null,
      })),
    },
    null,
    2,
  );
}

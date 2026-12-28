import {
  recordCallFailureEvent,
  recordCallSessionSummary,
  type CallFailureCategory,
  type TurnFetchStatus,
} from "@/modules/messaging/call-telemetry";
import {
  buildCallSessionSummaryPayload,
  buildFallbackPeerDiagnostics,
  computeCallFailureHint,
  extractPeerDiagnosticsFromStats,
  hasTurnIceServerConfigured,
  readPeerMediaWindow,
} from "@/modules/messaging/voice-call/voice-call-diagnostics";
import {
  DIAGNOSTICS_POLL_INTERVAL_MS,
  type CallDiagnosticsSummary,
  type CallParticipantPresence,
  type PeerCallDiagnostics,
  type PeerConnectionEntry,
} from "@/modules/messaging/voice-call/voice-call-types";

export interface CallTelemetryHost {
  peers: () => ReadonlyMap<string, PeerConnectionEntry>;
  participants: () => ReadonlyMap<string, CallParticipantPresence>;
  isAllowedMember: (userId: string) => boolean;
  isGroup: () => boolean;
  iceServers: () => RTCIceServer[];
  turnFetchStatus: () => TurnFetchStatus;
  watchdogRestarts: () => number;
  isDisposed: () => boolean;
  markPeerFailed: (userId: string) => void;
  /** Leitura periódica concluída (as avulsas não contam). */
  onSample: () => void;
  onChange: () => void;
}

export interface CallSessionCounters {
  maxPeers: number;
  connectedPeers: number;
  failedPeers: number;
  startedAt: number;
  turnServerCount: number;
  watchdogExhausted: number;
  signalSendFailures: number;
  signalingErrors: number;
  cameraUsed: boolean;
  screenShareUsed: boolean;
}

/** Diagnóstico WebRTC periódico e telemetria de falhas de uma chamada. */
export class CallTelemetry {
  diagnostics: CallDiagnosticsSummary = {
    hasTurnConfigured: false,
    turnFetchStatus: "pending",
    peers: [],
    updatedAt: Date.now(),
    failureHint: null,
  };
  private diagnosticsTimer: ReturnType<typeof setInterval> | null = null;
  private readonly reportedFailurePeers = new Set<string>();
  private readonly reportedSessionCategories = new Set<CallFailureCategory>();
  private readonly peerTelemetrySnapshots = new Map<
    string,
    PeerCallDiagnostics
  >();
  private summaryReported = false;

  constructor(private readonly host: CallTelemetryHost) {}

  refreshTurnStatus(): void {
    this.diagnostics = {
      ...this.diagnostics,
      hasTurnConfigured: hasTurnIceServerConfigured(this.host.iceServers()),
      turnFetchStatus: this.host.turnFetchStatus(),
      updatedAt: Date.now(),
    };
  }

  stopPolling(): void {
    if (this.diagnosticsTimer !== null) {
      clearInterval(this.diagnosticsTimer);
      this.diagnosticsTimer = null;
    }
  }

  async collectDiagnostics(): Promise<CallDiagnosticsSummary> {
    const hasTurn = hasTurnIceServerConfigured(this.host.iceServers());
    const peerDiagnostics: PeerCallDiagnostics[] = [];

    for (const [remoteUserId, entry] of this.host.peers().entries()) {
      if (!this.host.isAllowedMember(remoteUserId)) {
        continue;
      }
      const participant = this.host.participants().get(remoteUserId);
      const remoteLabel = participant?.fullName ?? "Participante";
      const iceConnectionState = entry.pc.iceConnectionState ?? "new";
      const connectionState = entry.pc.connectionState ?? "new";
      const connectMs =
        entry.connectedAt !== null
          ? Math.max(0, entry.connectedAt - entry.createdAt)
          : null;

      if (typeof entry.pc.getStats === "function") {
        try {
          const stats = await entry.pc.getStats();
          const diag = extractPeerDiagnosticsFromStats(stats, {
            remoteUserId,
            remoteLabel,
            iceConnectionState,
            connectionState,
            connectMs,
          });
          diag.media = readPeerMediaWindow(entry, stats);
          entry.lastDiagnostics = diag;
          this.peerTelemetrySnapshots.set(remoteUserId, diag);
          peerDiagnostics.push(diag);
          continue;
        } catch {
          // fallback sem stats detalhados
        }
      }

      const fallbackDiag = buildFallbackPeerDiagnostics({
        remoteUserId,
        remoteLabel,
        iceConnectionState,
        connectionState,
        connectMs,
      });
      entry.lastDiagnostics = fallbackDiag;
      this.peerTelemetrySnapshots.set(remoteUserId, fallbackDiag);
      peerDiagnostics.push(fallbackDiag);
    }

    const summary: CallDiagnosticsSummary = {
      hasTurnConfigured: hasTurn,
      turnFetchStatus: this.host.turnFetchStatus(),
      peers: peerDiagnostics,
      updatedAt: Date.now(),
      failureHint: computeCallFailureHint(hasTurn, peerDiagnostics),
    };
    this.diagnostics = summary;
    return summary;
  }

  startPolling(): void {
    if (this.diagnosticsTimer !== null || this.host.isDisposed()) {
      return;
    }
    this.diagnosticsTimer = setInterval(() => {
      if (this.host.isDisposed()) {
        return;
      }
      void this.collectDiagnostics().then(() => {
        this.host.onSample();
        this.host.onChange();
      });
    }, DIAGNOSTICS_POLL_INTERVAL_MS);
  }

  async reportPeerFailure(
    entry: PeerConnectionEntry,
    overrideCategory?: CallFailureCategory,
  ): Promise<void> {
    entry.everFailed = true;
    this.host.markPeerFailed(entry.remoteUserId);

    const dedupKey = `${entry.remoteUserId}:${entry.remoteSessionId}:${overrideCategory ?? "ice_failed"}`;
    if (this.reportedFailurePeers.has(dedupKey)) {
      return;
    }
    this.reportedFailurePeers.add(dedupKey);

    const summary = await this.collectDiagnostics();
    const peerDiag = summary.peers.find(
      (p) => p.remoteUserId === entry.remoteUserId,
    );

    const category: CallFailureCategory =
      overrideCategory ??
      (!summary.hasTurnConfigured
        ? "ice_failed_no_turn"
        : !peerDiag?.usingTurn
          ? "ice_failed_no_relay"
          : "ice_failed_with_turn");

    const shouldAlsoLogClient = !this.reportedSessionCategories.has(category);
    this.reportedSessionCategories.add(category);

    void recordCallFailureEvent(
      {
        category,
        isGroup: this.host.isGroup(),
        peerCount: this.host.peers().size,
        hasTurnConfigured: summary.hasTurnConfigured,
        turnFetchStatus: this.host.turnFetchStatus(),
        usingTurn: peerDiag?.usingTurn ?? false,
        iceState:
          peerDiag?.iceConnectionState ??
          entry.pc.iceConnectionState ??
          "unknown",
        connectionState:
          peerDiag?.connectionState ?? entry.pc.connectionState ?? "failed",
        candidateType: peerDiag?.candidateType ?? "unknown",
        localProtocol: peerDiag?.localProtocol ?? "unknown",
        relayProtocol: peerDiag?.relayProtocol ?? "unknown",
        rttMs: peerDiag?.rttMs ?? null,
        packetLossPct: peerDiag?.packetLossPct ?? null,
        jitterMs: peerDiag?.jitterMs ?? null,
        negotiationAttempts: entry.negotiationAttempts,
      },
      { alsoReportClientLog: shouldAlsoLogClient },
    );
    this.host.onChange();
  }

  reportSessionFailure(category: CallFailureCategory): void {
    if (this.reportedSessionCategories.has(category)) {
      return;
    }
    this.reportedSessionCategories.add(category);
    const hasTurn = hasTurnIceServerConfigured(this.host.iceServers());
    void recordCallFailureEvent(
      {
        category,
        isGroup: this.host.isGroup(),
        peerCount: this.host.peers().size,
        hasTurnConfigured: hasTurn,
        turnFetchStatus: this.host.turnFetchStatus(),
        usingTurn: false,
        iceState: "unknown",
        connectionState: "unknown",
        candidateType: "unknown",
        localProtocol: "unknown",
        relayProtocol: "unknown",
        rttMs: null,
        packetLossPct: null,
        jitterMs: null,
        negotiationAttempts: this.host.watchdogRestarts(),
      },
      { alsoReportClientLog: category !== "signal_send_failed" },
    );
  }

  emitSessionSummary(session: CallSessionCounters): void {
    if (this.summaryReported) {
      return;
    }
    const hasNotableEvent =
      session.maxPeers > 0 ||
      session.signalingErrors > 0 ||
      (this.host.turnFetchStatus() !== "ok" && this.host.turnFetchStatus() !== "pending");
    if (!hasNotableEvent) {
      return;
    }
    this.summaryReported = true;

    void recordCallSessionSummary(
      buildCallSessionSummaryPayload({
        isGroup: this.host.isGroup(),
        maxPeers: session.maxPeers,
        connectedPeers: session.connectedPeers,
        failedPeers: session.failedPeers,
        startedAt: session.startedAt,
        iceServers: this.host.iceServers(),
        turnFetchStatus: this.host.turnFetchStatus(),
        turnServerCount: session.turnServerCount,
        snapshots: Array.from(this.peerTelemetrySnapshots.values()),
        watchdogRestarts: this.host.watchdogRestarts(),
        watchdogExhausted: session.watchdogExhausted,
        signalSendFailures: session.signalSendFailures,
        signalingErrors: session.signalingErrors,
        cameraUsed: session.cameraUsed,
        screenShareUsed: session.screenShareUsed,
      }),
    );
  }
}

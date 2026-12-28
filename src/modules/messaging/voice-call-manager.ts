import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { isFeatureEnabled } from "@/lib/feature-flags";
import {
  openResilientChannel,
  type ChannelStatus,
} from "@/lib/supabase/resilient-channel";
import {
  type CallFailureCategory,
  type TurnFetchStatus,
} from "@/modules/messaging/call-telemetry";
import {
  callSignalEnvelopeSchema,
  MAX_GROUP_MEMBERS,
  resolveWebRtcIceServers,
  type CallSignalEnvelope,
} from "@/modules/messaging/messaging-schemas";
import { translateForScreen } from "@/modules/i18n/i18n-service";
import type { CompanionHost } from "@/modules/messaging/companion/companion-host";
import type { CompanionMedia } from "@/modules/messaging/companion/companion-protocol";
import {
  acquireCameraVideoStream,
  acquireScreenShareStream,
  createVoiceActivityMonitor,
  createCompanionCameraStream,
  isAuthorizedCameraTrack,
  isAuthorizedScreenShareTrack,
  MediaCaptureCancelledError,
  stopMediaStream,
} from "@/modules/messaging/webrtc-media";
import { voicePrefsStore } from "@/modules/settings/voice-settings";
import {
  computeCallFailureHint,
  countTurnIceServers,
  extractPeerDiagnosticsFromStats,
  fetchTurnIceServersFromEdge,
  hasTurnIceServerConfigured,
} from "@/modules/messaging/voice-call/voice-call-diagnostics";
import {
  attachAudioTrackToPeers,
  attachLocalTracksToPeer,
  publishVideoTrackToPeers,
  removeVideoTrackFromPeers,
} from "@/modules/messaging/voice-call/voice-call-media";
import {
  emitPomodoroMessage,
  registerPomodoroSender,
} from "@/modules/messaging/voice-call/pomodoro-bridge";
import { POMODORO_EVENT } from "@/modules/messaging/voice-call/shared-pomodoro";
import { MicrophoneSession } from "@/modules/messaging/voice-call/microphone-session";
import {
  createPeerConnectionEntry,
  executePeerNegotiationWatchdog,
  isFromNewConnection,
  renegotiatePeerConnection,
  sendPendingOffer,
  settleBeforeRollback,
  schedulePeerNegotiationWatchdog,
  teardownPeerEntry,
} from "@/modules/messaging/voice-call/voice-call-peer-mesh";
import {
  CALL_DECLINED_EVENT,
  createCallRealtimeChannel,
  parseCallDecline,
  parsePresenceEntries,
  PendingSignalBuffer,
  sendCallSignalWithRetry,
} from "@/modules/messaging/voice-call/voice-call-signaling";
import {
  CallTelemetry,
} from "@/modules/messaging/voice-call/voice-call-telemetry";
import { CallQualityController } from "@/modules/messaging/voice-call/quality-controller";
import {
  readCallQualityPreset,
  subscribeCallQualityPreset,
} from "@/modules/messaging/voice-call/quality-preference";
import {
  applyCallStateOverrides,
  createCallPresenceTracker,
} from "@/modules/messaging/voice-call/call-presence-tracker";
import {
  createSessionId,
  isPolitePeer,
  PEER_ABSENCE_GRACE_MS,
  PEER_RECOVERY_MIN_INTERVAL_MS,
  type CallCandidateType,
  type CallDiagnosticsSummary,
  type CallParticipantPresence,
  type CallUserIdentity,
  type PeerCallDiagnostics,
  type PeerConnectionEntry,
  type VoiceCallManagerOptions,
  type VoiceCallSnapshot,
  type CallMediaSource,
} from "@/modules/messaging/voice-call/voice-call-types";

export {
  computeCallFailureHint,
  countTurnIceServers,
  extractPeerDiagnosticsFromStats,
  hasTurnIceServerConfigured,
  isPolitePeer,
  type CallCandidateType,
  type CallDiagnosticsSummary,
  type CallParticipantPresence,
  type CallUserIdentity,
  type PeerCallDiagnostics,
  type VoiceCallManagerOptions,
  type VoiceCallSnapshot,
};

export class VoiceCallSessionManager {
  private readonly client: CoditSupabaseClient;
  readonly callId: string;
  private readonly conversationId: string;
  private readonly conversationTitle: string;
  private readonly isGroup: boolean;
  private readonly localUser: CallUserIdentity;
  private readonly localSessionId: string;
  private readonly onStateChange: (snapshot: VoiceCallSnapshot) => void;
  private readonly onCallTimeout?: (reason: "missed" | "timeout") => void;
  private readonly onSuperseded?: () => void;
  private readonly onDeclined?: () => void;
  private iceServers: RTCIceServer[];

  private allowedMemberIds: Set<string>;
  private channel: RealtimeChannel | null = null;
  private closeChannel: () => void = () => {};
  private unregisterPomodoro: () => void = () => {};
  private localCameraStream: MediaStream | null = null;
  private localScreenStream: MediaStream | null = null;
  private status: "connecting" | "connected" = "connecting";
  private micWarning: string | null = null;
  private isMuted = false;
  private isDeafened = false;
  /** O fone foi silenciado com o microfone aberto: reativá-lo devolve a voz. */
  private unmuteWithSound = false;
  private isCameraEnabled = false;
  private cameraFacingMode: "user" | "environment" = "user";
  private isScreenSharing = false;
  private disposed = false;
  private error: string | null = null;
  private readonly startedAt = Date.now();
  private readonly joinedAt = new Date().toISOString();

  private readonly participants = new Map<string, CallParticipantPresence>();
  private readonly peers = new Map<string, PeerConnectionEntry>();
  private readonly speakingUserIds = new Set<string>();
  private stateSeq = 0;
  private readonly remoteStates = new Map<string, CallParticipantPresence>();
  private readonly greetedSessions = new Set<string>();
  private readonly presenceTracker = createCallPresenceTracker(() => {
    // Falhas transitórias de presence não encerram a chamada ativa.
    void this.channel?.track(this.buildLocalPresence()).catch(() => undefined);
  });
  private readonly audioMonitors = new Map<string, () => void>();
  private readonly pendingSignalBuffer = new PendingSignalBuffer();
  private readonly telemetry = new CallTelemetry({
    peers: () => this.peers,
    participants: () => this.participants,
    isAllowedMember: (userId) => this.allowedMemberIds.has(userId),
    isGroup: () => this.isGroup,
    iceServers: () => this.iceServers,
    turnFetchStatus: () => this.turnFetchStatus,
    watchdogRestarts: () => this.watchdogRestarts,
    isDisposed: () => this.disposed,
    markPeerFailed: (userId) => this.everFailedPeers.add(userId),
    onSample: () => void this.quality?.tick(),
    onChange: () => this.emit(),
  });
  /** `null` com o recurso desligado: valem os limites fixos de sempre. */
  private readonly quality = isFeatureEnabled("adaptiveCallQuality")
    ? new CallQualityController({
        peers: () => this.peers,
        localTrack: (kind) =>
          (kind === "camera" ? this.localCameraStream : this.localScreenStream)?.getVideoTracks()[0] ??
          null,
        preset: readCallQualityPreset,
      })
    : null;
  private unsubscribeQuality: () => void = () => {};
  private unsubscribeCamera: () => void = () => {};
  private cameraPreference = "";
  
  
  
  
  private companion: CompanionHost | null = null;
  private cameraSource: CallMediaSource = "computer";
  private microphoneSource: CallMediaSource = "computer";
  private readonly microphone = new MicrophoneSession({
    onReady: (stream) => this.publishMicrophone(stream),
    onLost: (message) => {
      this.micWarning = message;
      this.speakingUserIds.delete(this.localUser.userId);
      void this.publishPresence();
      this.emit();
    },
    onSpeaking: (speaking) => {
      if (speaking) {
        this.speakingUserIds.add(this.localUser.userId);
      } else {
        this.speakingUserIds.delete(this.localUser.userId);
      }
      this.emit();
    },
  });
  /** Sessões que avisaram que desligaram: a presença delas pode demorar a sair. */
  private readonly endedSessions = new Set<string>();
  /** Desde quando cada amigo sumiu da sala sem desligar. */
  private readonly absentSince = new Map<string, number>();
  private absenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly ownOlderSessions = new Set<string>();
  private superseded = false;
  private rosterKnown = false;
  private readonly rosterWaiters = new Set<() => void>();
  private readonly declinedBy = new Set<string>();
  private readonly everConnectedPeers = new Set<string>();
  private readonly everFailedPeers = new Set<string>();
  private turnFetchStatus: TurnFetchStatus = "pending";
  private turnServerCount = 0;
  private maxPeers = 0;
  private watchdogRestarts = 0;
  private watchdogExhaustedCount = 0;
  private signalSendFailures = 0;
  private signalingErrors = 0;
  private cameraUsed = false;
  private screenShareUsed = false;
  

  constructor(options: VoiceCallManagerOptions) {
    this.client = options.client;
    this.callId = options.callId ?? createSessionId();
    this.conversationId = options.conversationId;
    this.conversationTitle = options.conversationTitle;
    this.isGroup = options.isGroup;
    this.localUser = options.localUser;
    this.allowedMemberIds = new Set(options.allowedMemberIds);
    this.onStateChange = options.onStateChange;
    this.onCallTimeout = options.onCallTimeout;
    this.onSuperseded = options.onSuperseded;
    this.onDeclined = options.onDeclined;
    this.localSessionId = createSessionId();
    this.iceServers = resolveWebRtcIceServers();
    this.turnServerCount = countTurnIceServers(this.iceServers);
    this.telemetry.refreshTurnStatus();

    this.participants.set(this.localUser.userId, this.buildLocalPresence());
  }

  private get hasMicrophone(): boolean {
    return this.microphone.stream !== null;
  }

  private buildLocalPresence(): CallParticipantPresence {
    return {
      ...this.localUser,
      sessionId: this.localSessionId,
      muted: this.isMuted || !this.hasMicrophone,
      deafened: this.isDeafened,
      cameraEnabled: this.isCameraEnabled,
      screenSharing: this.isScreenSharing,
      cameraStreamId: this.localCameraStream?.id ?? null,
      screenStreamId: this.localScreenStream?.id ?? null,
      joinedAt: this.joinedAt,
      stateSeq: this.stateSeq,
    };
  }

  private getLocalVideoTrackMeta(): {
    cameraStreamId: string | null;
    screenStreamId: string | null;
  } {
    return {
      cameraStreamId: this.localCameraStream?.id ?? null,
      screenStreamId: this.localScreenStream?.id ?? null,
    };
  }

  getSnapshot(): VoiceCallSnapshot {
    const remoteAudioStreams = new Map<string, MediaStream>();
    const remoteCameraStreams = new Map<string, MediaStream>();
    const remoteScreenStreams = new Map<string, MediaStream>();

    for (const [remoteUserId, entry] of this.peers.entries()) {
      if (!this.allowedMemberIds.has(remoteUserId)) {
        continue;
      }

      if (entry.remoteAudioStream) {
        remoteAudioStreams.set(remoteUserId, entry.remoteAudioStream);
      }

      const presence = this.participants.get(remoteUserId);
      if (entry.remoteCameraStream && presence?.cameraEnabled) {
        remoteCameraStreams.set(remoteUserId, entry.remoteCameraStream);
      }

      if (entry.remoteScreenStream && presence?.screenSharing) {
        remoteScreenStreams.set(remoteUserId, entry.remoteScreenStream);
      }
    }

    const orderedParticipants = Array.from(this.participants.values())
      .filter((participant) => this.allowedMemberIds.has(participant.userId))
      .slice(0, MAX_GROUP_MEMBERS)
      .sort((a, b) => {
        if (a.userId === this.localUser.userId) {
          return -1;
        }
        if (b.userId === this.localUser.userId) {
          return 1;
        }
        return a.joinedAt.localeCompare(b.joinedAt);
      });

    const peerStates = Array.from(this.peers.values())
      .filter((entry) => this.allowedMemberIds.has(entry.remoteUserId))
      .map((entry) => entry.pc.connectionState);
    const mediaStatus: VoiceCallSnapshot["mediaStatus"] =
      peerStates.length === 0
        ? "waiting"
        : peerStates.some((state) => state === "connected")
          ? "connected"
          : peerStates.every((state) => state === "failed")
            ? "failed"
            : "connecting";

    return {
      callId: this.callId,
      conversationId: this.conversationId,
      conversationTitle: this.conversationTitle,
      isGroup: this.isGroup,
      status: this.status,
      mediaStatus,
      participants: orderedParticipants,
      speakingUserIds: Array.from(this.speakingUserIds),
      remoteAudioStreams,
      remoteCameraStreams,
      remoteScreenStreams,
      localCameraStream: this.localCameraStream,
      localScreenStream: this.localScreenStream,
      hasMicrophone: this.hasMicrophone,
      microphoneLabel:
        (this.microphoneSource === "phone" && this.companion?.snapshot.deviceLabel) ||
        this.microphone.label,
      micWarning: this.micWarning,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
      isCameraEnabled: this.isCameraEnabled,
      cameraFacingMode:
        this.cameraSource === "phone" && this.companion
          ? this.companion.facing
          : this.cameraFacingMode,
      isScreenSharing: this.isScreenSharing,
      companion: this.companion && {
        ...this.companion.snapshot,
        cameraSource: this.cameraSource,
        microphoneSource: this.microphoneSource,
      },
      startedAt: this.startedAt,
      error: this.error,
      diagnostics: this.telemetry.diagnostics,
    };
  }

    collectDiagnostics(): Promise<CallDiagnosticsSummary> {
    return this.telemetry.collectDiagnostics();
  }

  

    private reportCallFailureTelemetry(
    entry: PeerConnectionEntry,
    overrideCategory?: CallFailureCategory,
  ): Promise<void> {
    return this.telemetry.reportPeerFailure(entry, overrideCategory);
  }

    private reportSessionLevelFailure(category: CallFailureCategory): void {
    this.telemetry.reportSessionFailure(category);
  }

    private emitCallSessionSummary(): void {
    this.telemetry.emitSessionSummary({
      maxPeers: this.maxPeers,
      connectedPeers: this.everConnectedPeers.size,
      failedPeers: this.everFailedPeers.size,
      startedAt: this.startedAt,
      turnServerCount: this.turnServerCount,
      watchdogExhausted: this.watchdogExhaustedCount,
      signalSendFailures: this.signalSendFailures,
      signalingErrors: this.signalingErrors,
      cameraUsed: this.cameraUsed,
      screenShareUsed: this.screenShareUsed,
    });
  }

  private emit(): void {
    if (!this.disposed) {
      this.companion?.reportUsage({
        camera: this.isCameraEnabled && this.cameraSource === "phone",
        microphone: this.hasMicrophone && this.microphoneSource === "phone",
        muted: this.isMuted,
      });
      this.onStateChange(this.getSnapshot());
    }
  }

  /** Aviso dispensado pelo usuário não pode voltar no próximo snapshot. */
  clearError(): void {
    this.error = null;
    this.emit();
  }

  async start(): Promise<void> {
    this.emit();
    const turnReady = this.loadTurnIceServers();

    const { joinMuted, joinDeafened } = voicePrefsStore.read();
    this.isDeafened = joinDeafened;
    this.unmuteWithSound = joinDeafened && !joinMuted;
    this.setMuted(joinMuted || joinDeafened);
    try {
      await this.microphone.start();
    } catch (micErr) {
      this.setMuted(true);
      this.micWarning =
        micErr instanceof Error
          ? micErr.message
          : "Microfone indisponível. Você entrou em modo escuta.";
    }
    if (this.disposed) {
      return;
    }

    this.emit();

    await turnReady;
    if (this.disposed) {
      return;
    }
    this.telemetry.refreshTurnStatus();
    this.telemetry.startPolling();
    this.cameraPreference = voicePrefsStore.read().cameraDeviceId;
    this.unsubscribeCamera = voicePrefsStore.subscribe(() => this.handleCameraPrefChange());
    if (this.quality) {
      this.unsubscribeQuality = subscribeCallQualityPreset(() => void this.quality?.apply());
    }

    this.unregisterPomodoro = registerPomodoroSender(this.conversationId, async (payload) => {
      if (!this.channel || this.disposed) return false;
      const result = await this.channel.send({
        type: "broadcast",
        event: POMODORO_EVENT,
        payload,
      });
      return result === "ok";
    });
    this.closeChannel = openResilientChannel(
      this.client,
      () => (this.channel = this.createChannel()),
      { onStatus: (status) => this.handleChannelStatus(status) },
    );
  }

  private createChannel(): RealtimeChannel {
    return createCallRealtimeChannel(
      this.client,
      this.conversationId,
      this.localUser.userId,
    )
      .on("presence", { event: "sync" }, () => {
        this.handleRosterSync();
      })
      .on("broadcast", { event: "call:state" }, (event) => {
        this.handleRemoteState(event?.payload);
      })
      .on("broadcast", { event: CALL_DECLINED_EVENT }, (event) => {
        this.handleDecline(event?.payload);
      })
      .on("broadcast", { event: POMODORO_EVENT }, (event) => {
        emitPomodoroMessage(this.conversationId, event?.payload);
      })
      .on("broadcast", { event: "webrtc:signal" }, (event) => {
        const rawPayload =
          event && typeof event === "object" && "payload" in event
            ? event.payload
            : event;
        void this.handleIncomingSignalPayload(rawPayload);
      });
  }

  private handleChannelStatus(status: ChannelStatus): void {
    if (this.disposed) {
      return;
    }
    if (status === "SUBSCRIBED") {
      const isBack = this.status === "connected";
      this.status = "connected";
      this.error = null;
      this.presenceTracker.reset();
      void this.publishPresence();
      this.handlePresenceSync();
      if (isBack) {
        this.recoverConnections();
      }
      this.emit();
      return;
    }
    this.signalingErrors += 1;
    this.reportSessionLevelFailure("signaling_channel_error");
    this.error =
      "Conexão de sinalização instável. Tentando restabelecer a chamada...";
    this.emit();
  }

  private async loadTurnIceServers(): Promise<void> {
    const result = await fetchTurnIceServersFromEdge(
      this.client,
      this.iceServers,
    );
    this.iceServers = result.iceServers;
    this.turnServerCount = result.turnServerCount;
    this.turnFetchStatus = result.turnFetchStatus;
    if (result.failed) {
      this.reportSessionLevelFailure("turn_fetch_failed");
    }
  }

  /** Leva a faixa nova (ou trocada) a quem já está na chamada, sem renegociar. */
  private publishMicrophone(stream: MediaStream): void {
    this.micWarning = null;
    const track = stream.getAudioTracks()[0];
    if (track) {
      void attachAudioTrackToPeers(
        this.peers.values(),
        track,
        stream,
        (entry) => this.renegotiatePeer(entry),
      );
    }
    void this.publishPresence();
    this.emit();
  }

  private setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.microphone.setMuted(muted);
    if (muted) {
      this.speakingUserIds.delete(this.localUser.userId);
    }
  }

  /** Tenta o microfone agora e, se conseguir, já entra falando. */
  async retryMicrophone(): Promise<boolean> {
    if (this.disposed) {
      return false;
    }
    // Sem o microfone do celular, este clique é o pedido para usar o do computador.
    if (this.microphoneSource === "phone" && !this.companion?.microphoneTrack) {
      this.microphoneSource = "computer";
    }
    const ready = await this.microphone.retry();
    if (this.disposed) {
      return false;
    }
    if (ready) {
      this.setMuted(false);
      void this.publishPresence();
    }
    this.emit();
    return ready;
  }

  private async publishPresence(): Promise<void> {
    if (!this.channel || this.disposed) {
      return;
    }

    this.stateSeq += 1;
    this.participants.set(this.localUser.userId, this.buildLocalPresence());
    this.presenceTracker.request();
    this.broadcastLocalState();
  }

  private broadcastLocalState(): void {
    void this.channel
      ?.send({
        type: "broadcast",
        event: "call:state",
        payload: this.buildLocalPresence(),
      })
      .catch(() => undefined);
  }

  private handleRemoteState(payload: unknown): void {
    const state = payload as Partial<CallParticipantPresence> | null;
    if (
      this.disposed ||
      !state ||
      typeof state.userId !== "string" ||
      typeof state.sessionId !== "string" ||
      typeof state.stateSeq !== "number" ||
      state.userId === this.localUser.userId ||
      !this.allowedMemberIds.has(state.userId)
    ) {
      return;
    }
    const known = this.remoteStates.get(state.userId);
    if (
      known?.sessionId === state.sessionId &&
      (known.stateSeq ?? 0) >= state.stateSeq
    ) {
      return;
    }
    this.remoteStates.set(state.userId, state as CallParticipantPresence);
    this.handlePresenceSync();
  }

  /** Com todos os outros membros recusando, não há por que seguir chamando. */
  private handleDecline(payload: unknown): void {
    const decline = parseCallDecline(payload);
    if (
      this.disposed ||
      !decline ||
      (decline.callId !== null && decline.callId !== this.callId) ||
      this.participants.size > 1 ||
      this.hasEverConnected()
    ) {
      return;
    }
    this.declinedBy.add(decline.userId);
    const isEveryoneOut = Array.from(this.allowedMemberIds).every(
      (memberId) =>
        memberId === this.localUser.userId || this.declinedBy.has(memberId),
    );
    if (isEveryoneOut) {
      this.onDeclined?.();
    }
  }

  updateAllowedMembers(memberIds: ReadonlyArray<string>): void {
    this.allowedMemberIds = new Set(memberIds);

    for (const remoteUserId of Array.from(this.peers.keys())) {
      if (!this.allowedMemberIds.has(remoteUserId)) {
        this.teardownPeer(remoteUserId);
      }
    }

    for (const userId of Array.from(this.participants.keys())) {
      if (userId !== this.localUser.userId && !this.allowedMemberIds.has(userId)) {
        this.participants.delete(userId);
      }
    }

    this.emit();
  }

  /** Lista da sala vinda do servidor (o `presenceState` local começa vazio). */
  private handleRosterSync(): void {
    if (!this.channel || this.disposed) {
      return;
    }
    const ownSessions =
      this.channel.presenceState<CallParticipantPresence>()[
        this.localUser.userId
      ] ?? [];
    for (const { sessionId } of ownSessions) {
      if (
        sessionId === this.localSessionId ||
        this.ownOlderSessions.has(sessionId)
      ) {
        continue;
      }
      if (!this.rosterKnown) {
        this.ownOlderSessions.add(sessionId);
      } else if (!this.superseded) {
        // Dois aparelhos da mesma conta fariam os amigos alternar entre eles.
        this.superseded = true;
        this.onSuperseded?.();
      }
    }
    this.rosterKnown = true;
    this.handlePresenceSync();
    this.rosterWaiters.forEach((resolve) => resolve());
  }

  /** Espera a lista da sala chegar. `true` se já há mais alguém na chamada. */
  async whenRosterKnown(timeoutMs: number): Promise<boolean> {
    if (!this.rosterKnown && !this.disposed) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          this.rosterWaiters.delete(finish);
          resolve();
        };
        const timer = setTimeout(finish, timeoutMs);
        this.rosterWaiters.add(finish);
      });
    }
    return this.participants.size > 1;
  }

  /**
   * Sumir da sala não é desligar: a sinalização de um amigo pode cair com o áudio
   * direto ainda vivo. Só sai quem também ficou sem áudio, passada a tolerância.
   */
  private shouldKeepAbsentPeer(remoteUserId: string): boolean {
    const entry = this.peers.get(remoteUserId);
    if (
      !entry ||
      !this.allowedMemberIds.has(remoteUserId) ||
      this.endedSessions.has(entry.remoteSessionId)
    ) {
      return false;
    }
    if (entry.pc.connectionState === "connected") {
      this.absentSince.delete(remoteUserId);
      return true;
    }
    const since = this.absentSince.get(remoteUserId) ?? Date.now();
    this.absentSince.set(remoteUserId, since);
    const remaining = since + PEER_ABSENCE_GRACE_MS - Date.now();
    if (remaining <= 0) {
      return false;
    }
    this.absenceTimer ??= setTimeout(() => {
      this.absenceTimer = null;
      this.handlePresenceSync();
    }, remaining);
    return true;
  }

  private handlePresenceSync(): void {
    if (!this.channel || this.disposed) {
      return;
    }

    const rawState = applyCallStateOverrides(
      this.channel.presenceState<CallParticipantPresence>(),
      this.remoteStates,
      this.endedSessions,
    );
    const { nextParticipants, activeRemoteIds } = parsePresenceEntries(
      rawState,
      this.buildLocalPresence(),
      this.allowedMemberIds,
    );

    for (const remoteUserId of activeRemoteIds) {
      const normalized = nextParticipants.get(remoteUserId);
      if (!normalized) {
        continue;
      }

      const existingPeer = this.peers.get(remoteUserId);
      if (
        !existingPeer ||
        existingPeer.remoteSessionId !== normalized.sessionId
      ) {
        const created = this.ensurePeerConnection(
          remoteUserId,
          normalized.sessionId,
        );
        if (created) {
          created.expectedCameraStreamId = normalized.cameraStreamId ?? null;
          created.expectedScreenStreamId = normalized.screenStreamId ?? null;
        }
      } else {
        if (normalized.cameraStreamId) {
          existingPeer.expectedCameraStreamId = normalized.cameraStreamId;
        }
        if (normalized.screenStreamId) {
          existingPeer.expectedScreenStreamId = normalized.screenStreamId;
        }
        if (!normalized.cameraEnabled && existingPeer.remoteCameraStream) {
          existingPeer.remoteCameraStream = null;
          existingPeer.expectedCameraStreamId = null;
        }
        if (!normalized.screenSharing && existingPeer.remoteScreenStream) {
          existingPeer.remoteScreenStream = null;
          existingPeer.expectedScreenStreamId = null;
        }
      }
    }

    for (const [remoteUserId, entry] of Array.from(this.peers)) {
      if (activeRemoteIds.has(remoteUserId)) {
        if (this.absentSince.delete(remoteUserId)) {
          this.recoverPeer(entry);
        }
        continue;
      }
      const lastKnown = this.participants.get(remoteUserId);
      if (lastKnown && this.shouldKeepAbsentPeer(remoteUserId)) {
        nextParticipants.set(remoteUserId, lastKnown);
      } else {
        this.teardownPeer(remoteUserId);
      }
    }

    this.participants.clear();
    for (const [id, entry] of nextParticipants.entries()) {
      this.participants.set(id, entry);
    }

    for (const remoteUserId of activeRemoteIds) {
      const presence = this.participants.get(remoteUserId);
      if (presence) {
        void this.flushPendingSignals(remoteUserId, presence.sessionId);
        // Quem acabou de entrar recebe o estado atual, mesmo com presence atrasado.
        if (!this.greetedSessions.has(presence.sessionId)) {
          this.greetedSessions.add(presence.sessionId);
          this.broadcastLocalState();
        }
      }
    }

    this.emit();
  }

  private ensurePeerConnection(
    remoteUserId: string,
    remoteSessionId: string,
  ): PeerConnectionEntry | null {
    if (
      this.disposed ||
      remoteUserId === this.localUser.userId ||
      !this.allowedMemberIds.has(remoteUserId)
    ) {
      return null;
    }

    const existing = this.peers.get(remoteUserId);
    if (existing && existing.remoteSessionId === remoteSessionId) {
      return existing;
    }

    if (existing) {
      this.teardownPeer(remoteUserId);
    }

    if (this.peers.size >= MAX_GROUP_MEMBERS - 1) {
      return null;
    }

    const entry = createPeerConnectionEntry({
      iceServers: this.iceServers,
      localUserId: this.localUser.userId,
      localSessionId: this.localSessionId,
      remoteUserId,
      remoteSessionId,
    });
    const { pc } = entry;

    this.peers.set(remoteUserId, entry);
    if (this.peers.size > this.maxPeers) {
      this.maxPeers = this.peers.size;
    }

    attachLocalTracksToPeer(entry, {
      audioStream: this.microphone.stream,
      cameraStream: this.localCameraStream,
      screenStream: this.localScreenStream,
    });

    pc.onnegotiationneeded = async () => {
      await this.renegotiatePeer(entry);
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || this.disposed) {
        return;
      }
      entry.routeFoundAt = Date.now();

      const init = event.candidate.toJSON();
      void this.sendSignal({
        conversationId: this.conversationId,
        fromUserId: this.localUser.userId,
        toUserId: remoteUserId,
        fromSessionId: this.localSessionId,
        toSessionId: remoteSessionId,
        kind: "ice-candidate",
        candidate: {
          candidate: init.candidate ?? "",
          sdpMid: init.sdpMid ?? null,
          sdpMLineIndex: init.sdpMLineIndex ?? null,
          usernameFragment: init.usernameFragment ?? null,
        },
      });
    };

    pc.oniceconnectionstatechange = () => {
      if (this.disposed) {
        return;
      }
      if (pc.iceConnectionState === "failed") {
        void this.reportCallFailureTelemetry(entry);
      } else {
        void this.collectDiagnostics().then(() => this.emit());
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) {
        return;
      }
      if (pc.connectionState === "connected") {
        this.absentSince.delete(remoteUserId);
        entry.negotiationAttempts = 0;
        if (entry.connectedAt === null) {
          entry.connectedAt = Date.now();
        }
        entry.everConnected = true;
        this.everConnectedPeers.add(entry.remoteUserId);
        if (entry.watchdogTimer !== null) {
          clearTimeout(entry.watchdogTimer);
          entry.watchdogTimer = null;
        }
        void this.collectDiagnostics().then(() => this.emit());
      } else if (pc.connectionState === "failed") {
        void this.reportCallFailureTelemetry(entry);
        try {
          pc.restartIce();
        } catch {
          // noop
        }
        this.scheduleNegotiationWatchdog(entry);
        this.handlePresenceSync();
      } else if (pc.connectionState === "disconnected") {
        this.scheduleNegotiationWatchdog(entry);
        this.handlePresenceSync();
        void this.collectDiagnostics().then(() => this.emit());
      }
      this.emit();
    };

    pc.ontrack = (event) => {
      if (this.disposed) {
        return;
      }

      const stream = event.streams[0] ?? new MediaStream([event.track]);

      if (event.track.kind === "audio") {
        entry.remoteAudioStream = stream;
        this.audioMonitors.get(remoteUserId)?.();
        const stopMonitor = createVoiceActivityMonitor(stream, (speaking) => {
          if (speaking) {
            this.speakingUserIds.add(remoteUserId);
          } else {
            this.speakingUserIds.delete(remoteUserId);
          }
          this.emit();
        });
        this.audioMonitors.set(remoteUserId, stopMonitor);
        this.emit();
        return;
      }

      if (event.track.kind === "video") {
        const presence = this.participants.get(remoteUserId);
        const streamId = stream.id ?? "";
        const expectedScreenId =
          entry.expectedScreenStreamId ?? presence?.screenStreamId ?? null;
        const expectedCameraId =
          entry.expectedCameraStreamId ?? presence?.cameraStreamId ?? null;

        const isCameraTrack =
          (expectedCameraId !== null && streamId === expectedCameraId) ||
          (expectedScreenId !== null &&
            streamId !== expectedScreenId &&
            Boolean(presence?.cameraEnabled)) ||
          (Boolean(presence?.cameraEnabled) && !presence?.screenSharing);

        if (isCameraTrack) {
          entry.remoteCameraStream = stream;
          event.track.onended = () => {
            if (entry.remoteCameraStream === stream) {
              entry.remoteCameraStream = null;
              this.emit();
            }
          };
        } else {
          entry.remoteScreenStream = stream;
          event.track.onended = () => {
            if (entry.remoteScreenStream === stream) {
              entry.remoteScreenStream = null;
              this.emit();
            }
          };
        }
        this.emit();
      }
    };

    this.scheduleNegotiationWatchdog(entry);
    return entry;
  }

  async handleIncomingSignalPayload(rawPayload: unknown): Promise<void> {
    if (this.disposed) {
      return;
    }

    const parsed = callSignalEnvelopeSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return;
    }

    const signal = parsed.data;
    if (
      signal.conversationId !== this.conversationId ||
      signal.toUserId !== this.localUser.userId ||
      signal.fromUserId === this.localUser.userId ||
      !this.allowedMemberIds.has(signal.fromUserId)
    ) {
      return;
    }

    if (
      signal.toSessionId &&
      signal.toSessionId !== this.localSessionId
    ) {
      return;
    }

    const activeParticipant = this.participants.get(signal.fromUserId);
    if (
      !activeParticipant ||
      activeParticipant.sessionId !== signal.fromSessionId
    ) {
      if (
        signal.kind === "offer" ||
        signal.kind === "answer" ||
        signal.kind === "ice-candidate"
      ) {
        this.pendingSignalBuffer.enqueue(
          `${signal.fromUserId}:${signal.fromSessionId}`,
          rawPayload,
        );
      }
      return;
    }

    const existingPeer = this.peers.get(signal.fromUserId);
    if (existingPeer && existingPeer.remoteSessionId !== signal.fromSessionId) {
      return;
    }

    if (signal.kind === "hangup") {
      this.endedSessions.add(signal.fromSessionId);
      this.teardownPeer(signal.fromUserId);
      this.participants.delete(signal.fromUserId);
      this.emit();
      return;
    }

    if (signal.kind === "video-track-state") {
      const existing = this.peers.get(signal.fromUserId);
      const participant = this.participants.get(signal.fromUserId);
      if (signal.trackKind === "camera") {
        if (existing) {
          existing.expectedCameraStreamId = signal.active
            ? (signal.streamId ?? existing.expectedCameraStreamId)
            : null;
          if (!signal.active) {
            existing.remoteCameraStream = null;
          }
        }
        if (participant) {
          this.participants.set(signal.fromUserId, {
            ...participant,
            cameraEnabled: signal.active,
            cameraStreamId: signal.active ? (signal.streamId ?? null) : null,
          });
        }
      } else {
        if (existing) {
          existing.expectedScreenStreamId = signal.active
            ? (signal.streamId ?? existing.expectedScreenStreamId)
            : null;
          if (!signal.active) {
            existing.remoteScreenStream = null;
          }
        }
        if (participant) {
          this.participants.set(signal.fromUserId, {
            ...participant,
            screenSharing: signal.active,
            screenStreamId: signal.active ? (signal.streamId ?? null) : null,
          });
        }
      }
      this.emit();
      return;
    }

    if (signal.kind === "camera-stopped") {
      const existing = this.peers.get(signal.fromUserId);
      if (existing) {
        existing.remoteCameraStream = null;
        existing.expectedCameraStreamId = null;
      }
      const participant = this.participants.get(signal.fromUserId);
      if (participant) {
        this.participants.set(signal.fromUserId, {
          ...participant,
          cameraEnabled: false,
          cameraStreamId: null,
        });
      }
      this.emit();
      return;
    }

    if (signal.kind === "screen-share-stopped") {
      const existing = this.peers.get(signal.fromUserId);
      if (existing) {
        existing.remoteScreenStream = null;
        existing.expectedScreenStreamId = null;
      }
      const participant = this.participants.get(signal.fromUserId);
      if (participant) {
        this.participants.set(signal.fromUserId, {
          ...participant,
          screenSharing: false,
          screenStreamId: null,
        });
      }
      this.emit();
      return;
    }

    if (
      (signal.kind === "offer" || signal.kind === "answer") &&
      existingPeer &&
      isFromNewConnection(existingPeer.pc, signal.sdp.sdp)
    ) {
      this.teardownPeer(signal.fromUserId);
      if (signal.kind === "answer") {
        // A conexão nova já nasce pedindo negociação: a oferta sai sozinha.
        this.ensurePeerConnection(signal.fromUserId, signal.fromSessionId);
        return;
      }
    }
    const entry = this.ensurePeerConnection(
      signal.fromUserId,
      signal.fromSessionId,
    );
    if (!entry) {
      return;
    }

    const { pc } = entry;

    if (signal.kind === "ice-candidate") {
      if (!pc.remoteDescription || entry.isRollingBack) {
        entry.pendingCandidates.push(signal.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(signal.candidate);
      } catch {
        // Ignorar candidatos atrasados após troca de descrição.
      }
      return;
    }

    const offerCollision =
      signal.kind === "offer" &&
      (entry.makingOffer || pc.signalingState !== "stable");

    entry.ignoreOffer = !entry.polite && offerCollision;
    if (entry.ignoreOffer) {
      return;
    }
    if (offerCollision) {
      await settleBeforeRollback(entry);
      if (this.disposed || this.peers.get(signal.fromUserId) !== entry) {
        return;
      }
    }

    if (signal.videoTrackMeta) {
      if (signal.videoTrackMeta.cameraStreamId !== undefined) {
        entry.expectedCameraStreamId =
          signal.videoTrackMeta.cameraStreamId ?? null;
      }
      if (signal.videoTrackMeta.screenStreamId !== undefined) {
        entry.expectedScreenStreamId =
          signal.videoTrackMeta.screenStreamId ?? null;
      }
    }

    try {
      await pc.setRemoteDescription(signal.sdp);

      while (entry.pendingCandidates.length > 0) {
        const candidate = entry.pendingCandidates.shift();
        if (candidate) {
          await pc.addIceCandidate(candidate).catch(() => undefined);
        }
      }

      if (signal.kind === "offer") {
        await pc.setLocalDescription();
        if (pc.localDescription && pc.localDescription.type === "answer") {
          await this.sendSignal({
            conversationId: this.conversationId,
            fromUserId: this.localUser.userId,
            toUserId: signal.fromUserId,
            fromSessionId: this.localSessionId,
            toSessionId: signal.fromSessionId,
            kind: "answer",
            sdp: {
              type: "answer",
              sdp: pc.localDescription.sdp,
            },
            videoTrackMeta: this.getLocalVideoTrackMeta(),
          });
        }
      }
    } catch {
      // Colisões ou estados encerrados podem falhar de forma segura.
    }
  }

  private async flushPendingSignals(
    remoteUserId: string,
    remoteSessionId: string,
  ): Promise<void> {
    const payloads = this.pendingSignalBuffer.drain(
      `${remoteUserId}:${remoteSessionId}`,
    );
    for (const payload of payloads) {
      if (this.disposed) {
        return;
      }
      await this.handleIncomingSignalPayload(payload);
    }
  }

  private offerParams(entry: PeerConnectionEntry) {
    return {
      entry,
      isDisposed: () => this.disposed,
      conversationId: this.conversationId,
      localUserId: this.localUser.userId,
      localSessionId: this.localSessionId,
      getVideoTrackMeta: () => this.getLocalVideoTrackMeta(),
      sendSignal: (signal: CallSignalEnvelope) => this.sendSignal(signal),
    };
  }

  private async renegotiatePeer(entry: PeerConnectionEntry): Promise<void> {
    await renegotiatePeerConnection(this.offerParams(entry));
  }

  private recreatePeer(stuck: PeerConnectionEntry): void {
    this.teardownPeer(stuck.remoteUserId);
    const next = this.ensurePeerConnection(
      stuck.remoteUserId,
      stuck.remoteSessionId,
    );
    if (next) {
      next.negotiationAttempts = stuck.negotiationAttempts;
      next.watchdogExhausted = stuck.watchdogExhausted;
      next.expectedCameraStreamId = stuck.expectedCameraStreamId;
      next.expectedScreenStreamId = stuck.expectedScreenStreamId;
    }
  }

  private scheduleNegotiationWatchdog(entry: PeerConnectionEntry): void {
    schedulePeerNegotiationWatchdog(entry, (target) =>
      this.runNegotiationWatchdog(target),
    );
  }

  private runNegotiationWatchdog(entry: PeerConnectionEntry): Promise<void> {
    return executePeerNegotiationWatchdog({
      entry,
      isDisposed: () => this.disposed,
      isCurrentEntry: () => this.peers.get(entry.remoteUserId) === entry,
      onRestart: () => {
        this.watchdogRestarts += 1;
      },
      onExhausted: (exhaustedEntry) => {
        this.watchdogExhaustedCount += 1;
        void this.reportCallFailureTelemetry(
          exhaustedEntry,
          "watchdog_exhausted",
        );
      },
      renegotiate: (peer) => this.renegotiatePeer(peer),
      recreate: (peer) => this.recreatePeer(peer),
      reschedule: (peer) => this.scheduleNegotiationWatchdog(peer),
    });
  }

  private recoverPeer(entry: PeerConnectionEntry): void {
    const isFirstTry = !entry.everConnected && entry.negotiationAttempts === 0;
    if (
      isFirstTry ||
      entry.pc.connectionState === "connected" ||
      Date.now() - entry.lastRecoveryAt < PEER_RECOVERY_MIN_INTERVAL_MS
    ) {
      return;
    }
    entry.lastRecoveryAt = Date.now();
    entry.negotiationAttempts = 0;
    entry.watchdogExhausted = false;
    void this.runNegotiationWatchdog(entry);
  }

  /**
   * A rede, a sinalização ou a janela voltaram: refaz agora o que não está
   * conectado e confere o microfone, sem esperar o relógio.
   */
  recoverConnections(): void {
    if (this.disposed) {
      return;
    }
    this.microphone.check();
    for (const entry of Array.from(this.peers.values())) {
      if (
        entry.pc.connectionState === "connected" &&
        entry.pc.signalingState === "have-local-offer"
      ) {
        void sendPendingOffer(this.offerParams(entry));
      } else {
        this.recoverPeer(entry);
      }
    }
  }

  private async sendSignal(signal: CallSignalEnvelope): Promise<void> {
    const sent = await sendCallSignalWithRetry(
      () => this.channel,
      () => this.disposed,
      signal,
    );
    if (!sent && !this.disposed && signal.kind !== "hangup") {
      this.signalSendFailures += 1;
      this.reportSessionLevelFailure("signal_send_failed");
    }
  }

  /** True quando algum peer já chegou a conectar nesta sessão (a chamada foi atendida). */
  hasEverConnected(): boolean {
    return this.everConnectedPeers.size > 0;
  }

  /** Mostra o código para usar o celular como câmera e microfone desta chamada. */
  async connectCompanion(): Promise<void> {
    if (this.disposed || !isFeatureEnabled("coditConnect")) {
      return;
    }
    const { CompanionHost } = await import(
      "@/modules/messaging/companion/companion-host"
    );
    if (
      this.disposed ||
      (this.companion && this.companion.snapshot.phase !== "ended")
    ) {
      return;
    }
    const companion: CompanionHost = new CompanionHost({
      client: this.client,
      conversationId: this.conversationId,
      iceServers: () => this.iceServers,
      onMedia: (media, previous) => {
        if (this.companion === companion) {
          void this.followCompanion(media, previous);
        }
      },
      onEnded: () => {
        if (this.companion === companion) {
          this.releaseCompanion();
        }
      },
      onChange: () => {
        if (this.companion === companion && !this.disposed) {
          this.emit();
        }
      },
    });
    this.companion = companion;
    this.emit();
    await companion.start();
  }

  async approveCompanion(): Promise<boolean> {
    return (await this.companion?.approve()) ?? false;
  }

  /** Também dispensa o aviso de um celular que já saiu. */
  disconnectCompanion(): void {
    this.companion?.close();
    this.companion = null;
    this.emit();
  }

  /**
   * A pessoa aprovou o celular aqui e ligou a fonte lá: ela passa a valer na chamada.
   * Desligou lá: some da chamada, sem ligar nada deste aparelho no lugar.
   */
  private async followCompanion(media: CompanionMedia, previous: CompanionMedia): Promise<void> {
    if (media.microphone !== previous.microphone) {
      if (media.microphone) {
        await this.selectMicrophoneSource("phone");
      } else if (this.microphoneSource === "phone") {
        this.microphone.park(translateForScreen("connect.mic.off"));
      }
    }
    if (media.camera !== previous.camera) {
      if (media.camera) {
        await this.selectCameraSource("phone");
      } else if (this.cameraSource === "phone") {
        await this.stopCamera();
      }
    }
  }

  /** O celular saiu: o que dependia dele para, e nada deste aparelho liga sozinho. */
  private releaseCompanion(): void {
    const usedMicrophone = this.microphoneSource === "phone";
    const usedCamera = this.cameraSource === "phone";
    this.microphoneSource = "computer";
    this.cameraSource = "computer";
    if (this.disposed) {
      return;
    }
    if (usedMicrophone) {
      this.microphone.park(translateForScreen("connect.mic.lost"));
    }
    if (usedCamera) {
      void this.stopCamera();
    }
  }

  async selectMicrophoneSource(source: CallMediaSource): Promise<boolean> {
    const track = source === "phone" ? (this.companion?.microphoneTrack ?? null) : null;
    if (this.disposed || (source === "phone" && !track)) {
      return false;
    }
    this.microphoneSource = source;
    // O mudo continua como estava: trocar de microfone não abre a voz de ninguém.
    const ready = await (track ? this.microphone.useExternal(track) : this.microphone.useOwn());
    this.emit();
    return ready;
  }

  async selectCameraSource(source: CallMediaSource): Promise<boolean> {
    if (this.disposed || (source === "phone" && !this.companion?.cameraTrack)) {
      return false;
    }
    if (source === this.cameraSource && (this.isCameraEnabled || source === "computer")) {
      return true;
    }
    const wasEnabled = this.isCameraEnabled;
    this.cameraSource = source;
    if (!wasEnabled) {
      this.emit();
      return source === "phone" ? this.startCamera() : true;
    }
    if (await this.replaceCamera(this.cameraFacingMode)) {
      return true;
    }
    await this.stopCamera();
    return false;
  }

  /** Câmera da fonte escolhida. A do celular só existe com o pareamento de pé. */
  private async openCamera(facingMode: "user" | "environment"): Promise<MediaStream> {
    if (this.cameraSource === "computer") {
      // Virar para a traseira é um pedido explícito: nesse caso a escolha salva não vale.
      const chosen = facingMode === "user" ? voicePrefsStore.read().cameraDeviceId : "";
      return acquireCameraVideoStream(undefined, facingMode, chosen);
    }
    const track = this.companion?.cameraTrack;
    if (!track) {
      throw new Error(translateForScreen("connect.camera.off"));
    }
    return createCompanionCameraStream(track);
  }

  toggleMute(): boolean {
    if (!this.hasMicrophone) {
      void this.retryMicrophone();
      return true;
    }

    this.unmuteWithSound = false;
    this.setMuted(!this.isMuted);
    void this.publishPresence();
    this.emit();
    return this.isMuted;
  }

  toggleDeafen(): boolean {
    this.isDeafened = !this.isDeafened;
    if (this.isDeafened) {
      this.unmuteWithSound = !this.isMuted;
      this.setMuted(true);
    } else if (this.unmuteWithSound) {
      this.unmuteWithSound = false;
      this.setMuted(false);
    }
    void this.publishPresence();
    this.emit();
    return this.isDeafened;
  }

  async startCamera(
    facingMode: "user" | "environment" = this.cameraFacingMode,
  ): Promise<boolean> {
    if (this.disposed) {
      return false;
    }

    if (this.isCameraEnabled && this.localCameraStream) {
      return true;
    }

    try {
      const cameraStream = await this.openCamera(facingMode);
      if (this.disposed) {
        stopMediaStream(cameraStream);
        return false;
      }

      const cameraTrack = cameraStream.getVideoTracks()[0];
      if (!cameraTrack || !isAuthorizedCameraTrack(cameraTrack)) {
        stopMediaStream(cameraStream);
        return false;
      }

      this.localCameraStream = cameraStream;
      this.cameraFacingMode = facingMode;
      this.isCameraEnabled = true;
      this.cameraUsed = true;
      this.error = null;

      cameraTrack.onended = () => {
        if (this.localCameraStream === cameraStream) {
          void this.stopCamera();
        }
      };

      await publishVideoTrackToPeers({
        peers: this.peers.values(),
        trackKind: "camera",
        track: cameraTrack,
        stream: cameraStream,
        conversationId: this.conversationId,
        localUserId: this.localUser.userId,
        localSessionId: this.localSessionId,
        sendSignal: (signal) => this.sendSignal(signal),
        renegotiate: (entry) => this.renegotiatePeer(entry),
      });

      void this.quality?.apply();
      await this.publishPresence();
      this.emit();
      return true;
    } catch (err) {
      this.error =
        err instanceof Error
          ? err.message
          : "Não foi possível ativar sua câmera.";
      this.emit();
      throw err;
    }
  }

  async switchCamera(): Promise<boolean> {
    if (this.disposed || !this.isCameraEnabled) {
      return false;
    }
    return this.replaceCamera(
      this.cameraFacingMode === "user" ? "environment" : "user",
    );
  }

  /** Outra câmera escolhida nas configurações ou no painel: troca sem sair da chamada. */
  private handleCameraPrefChange(): void {
    const next = voicePrefsStore.read().cameraDeviceId;
    if (next === this.cameraPreference) return;
    this.cameraPreference = next;
    if (this.isCameraEnabled && this.cameraSource === "computer") {
      void this.replaceCamera("user");
    }
  }

  /** Troca a câmera no ar: a nova assume antes de a anterior parar. */
  private async replaceCamera(
    nextFacingMode: "user" | "environment",
  ): Promise<boolean> {
    const previousStream = this.localCameraStream;

    try {
      const nextStream = await this.openCamera(nextFacingMode);
      if (this.disposed) {
        stopMediaStream(nextStream);
        return false;
      }

      const nextTrack = nextStream.getVideoTracks()[0];
      if (!nextTrack || !isAuthorizedCameraTrack(nextTrack)) {
        stopMediaStream(nextStream);
        return false;
      }

      this.localCameraStream = nextStream;
      this.cameraFacingMode = nextFacingMode;
      this.error = null;

      nextTrack.onended = () => {
        if (this.localCameraStream === nextStream) {
          void this.stopCamera();
        }
      };

      await publishVideoTrackToPeers({
        peers: this.peers.values(),
        trackKind: "camera",
        track: nextTrack,
        stream: nextStream,
        conversationId: this.conversationId,
        localUserId: this.localUser.userId,
        localSessionId: this.localSessionId,
        sendSignal: (signal) => this.sendSignal(signal),
        renegotiate: (entry) => this.renegotiatePeer(entry),
      });

      stopMediaStream(previousStream);
      void this.quality?.apply();
      await this.publishPresence();
      this.emit();
      return true;
    } catch (err) {
      this.error =
        err instanceof Error
          ? err.message
          : "Não foi possível alternar a câmera neste dispositivo.";
      this.emit();
      return false;
    }
  }

  async stopCamera(): Promise<void> {
    if (!this.isCameraEnabled && !this.localCameraStream) {
      return;
    }

    const currentStream = this.localCameraStream;
    this.localCameraStream = null;
    this.isCameraEnabled = false;
    stopMediaStream(currentStream);

    await removeVideoTrackFromPeers({
      peers: this.peers.values(),
      trackKind: "camera",
      conversationId: this.conversationId,
      localUserId: this.localUser.userId,
      localSessionId: this.localSessionId,
      sendSignal: (signal) => this.sendSignal(signal),
      renegotiate: (entry) => this.renegotiatePeer(entry),
    });

    await this.publishPresence();
    this.emit();
  }

  async startScreenShare(): Promise<boolean> {
    if (this.disposed) {
      return false;
    }

    if (this.isScreenSharing && this.localScreenStream) {
      return true;
    }

    try {
      const screenStream = await acquireScreenShareStream();
      if (this.disposed) {
        stopMediaStream(screenStream);
        return false;
      }

      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack || !isAuthorizedScreenShareTrack(screenTrack)) {
        stopMediaStream(screenStream);
        return false;
      }

      this.localScreenStream = screenStream;
      this.isScreenSharing = true;
      this.screenShareUsed = true;
      this.error = null;

      screenTrack.onended = () => {
        void this.stopScreenShare();
      };

      await publishVideoTrackToPeers({
        peers: this.peers.values(),
        trackKind: "screen",
        track: screenTrack,
        stream: screenStream,
        conversationId: this.conversationId,
        localUserId: this.localUser.userId,
        localSessionId: this.localSessionId,
        sendSignal: (signal) => this.sendSignal(signal),
        renegotiate: (entry) => this.renegotiatePeer(entry),
      });

      void this.quality?.apply();
      await this.publishPresence();
      this.emit();
      return true;
    } catch (err) {
      if (err instanceof MediaCaptureCancelledError) {
        return false;
      }
      this.error =
        err instanceof Error
          ? err.message
          : "Não foi possível compartilhar sua tela.";
      this.emit();
      throw err;
    }
  }

  async stopScreenShare(): Promise<void> {
    if (!this.isScreenSharing && !this.localScreenStream) {
      return;
    }

    const currentStream = this.localScreenStream;
    this.localScreenStream = null;
    this.isScreenSharing = false;
    stopMediaStream(currentStream);

    await removeVideoTrackFromPeers({
      peers: this.peers.values(),
      trackKind: "screen",
      conversationId: this.conversationId,
      localUserId: this.localUser.userId,
      localSessionId: this.localSessionId,
      sendSignal: (signal) => this.sendSignal(signal),
      renegotiate: (entry) => this.renegotiatePeer(entry),
    });

    await this.publishPresence();
    this.emit();
  }

  private teardownPeer(remoteUserId: string): void {
    const entry = this.peers.get(remoteUserId);
    if (!entry) {
      return;
    }

    this.audioMonitors.get(remoteUserId)?.();
    this.audioMonitors.delete(remoteUserId);
    this.speakingUserIds.delete(remoteUserId);
    teardownPeerEntry(entry);
    this.peers.delete(remoteUserId);
  }

  async leaveCall(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.absenceTimer !== null) {
      clearTimeout(this.absenceTimer);
      this.absenceTimer = null;
    }
    this.telemetry.stopPolling();
    this.unsubscribeQuality();
    this.unsubscribeCamera();
    this.presenceTracker.reset();
    this.rosterWaiters.forEach((resolve) => resolve());

    for (const entry of this.peers.values()) {
      void this.sendSignal({
        conversationId: this.conversationId,
        fromUserId: this.localUser.userId,
        toUserId: entry.remoteUserId,
        fromSessionId: this.localSessionId,
        toSessionId: entry.remoteSessionId,
        kind: "hangup",
      });
    }

    this.companion?.close();
    this.microphone.close();
    stopMediaStream(this.localCameraStream);
    stopMediaStream(this.localScreenStream);
    this.localCameraStream = null;
    this.localScreenStream = null;

    // Sair do canal já retira a presença. Sem esperar nada antes, o tópico fica
    // livre para quem desliga e entra de novo em seguida.
    this.unregisterPomodoro();
    this.closeChannel();
    this.channel = null;
    this.pendingSignalBuffer.clear();

    if (this.peers.size > 0) {
      await this.collectDiagnostics().catch(() => undefined);
    }
    this.emitCallSessionSummary();
    for (const remoteUserId of Array.from(this.peers.keys())) {
      this.teardownPeer(remoteUserId);
    }
  }
}

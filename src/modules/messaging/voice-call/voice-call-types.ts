import type {
  MediaWindowReader,
  PeerMediaWindow,
} from "@/modules/messaging/voice-call/media-window";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import type { CompanionHostSnapshot } from "@/modules/messaging/companion/companion-host";
import type {
  CallLocalProtocol,
  CallRelayProtocol,
  TurnFetchStatus,
} from "@/modules/messaging/call-telemetry";

export interface CallUserIdentity {
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string | null;
}

export interface CallParticipantPresence extends CallUserIdentity {
  sessionId: string;
  muted: boolean;
  deafened: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  cameraStreamId?: string | null;
  screenStreamId?: string | null;
  joinedAt: string;
  /** Contador de mudanças de estado desta sessão (mudo, fone, câmera, tela). */
  stateSeq?: number;
}

export type CallCandidateType =
  | "host"
  | "srflx"
  | "prflx"
  | "relay"
  | "unknown";

export interface PeerCallDiagnostics {
  remoteUserId: string;
  remoteLabel: string;
  iceConnectionState: string;
  connectionState: string;
  candidateType: CallCandidateType;
  usingTurn: boolean;
  localProtocol: CallLocalProtocol;
  relayProtocol: CallRelayProtocol;
  packetsLost: number | null;
  packetLossPct: number | null;
  rttMs: number | null;
  jitterMs: number | null;
  connectMs: number | null;
  /** Mídia da última janela de medição; ausente antes da segunda leitura. */
  media?: PeerMediaWindow | null;
}

export interface CallDiagnosticsSummary {
  hasTurnConfigured: boolean;
  turnFetchStatus: TurnFetchStatus;
  peers: PeerCallDiagnostics[];
  updatedAt: number;
  failureHint: string | null;
}

/** De qual aparelho sai a câmera ou o microfone desta pessoa. */
export type CallMediaSource = "computer" | "phone";

/** Celular conectado como câmera ou microfone (Codit Connect). */
export interface CallCompanionSnapshot extends CompanionHostSnapshot {
  cameraSource: CallMediaSource;
  microphoneSource: CallMediaSource;
}

export interface VoiceCallSnapshot {
  callId: string;
  conversationId: string;
  conversationTitle: string;
  isGroup: boolean;
  status: "connecting" | "connected";
  mediaStatus: "waiting" | "connecting" | "connected" | "failed";
  participants: CallParticipantPresence[];
  speakingUserIds: string[];
  remoteAudioStreams: Map<string, MediaStream>;
  remoteCameraStreams: Map<string, MediaStream>;
  remoteScreenStreams: Map<string, MediaStream>;
  localCameraStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  hasMicrophone: boolean;
  /** Nome do microfone em uso, como o sistema o apresenta. */
  microphoneLabel: string | null;
  micWarning: string | null;
  isMuted: boolean;
  isDeafened: boolean;
  isCameraEnabled: boolean;
  cameraFacingMode: "user" | "environment";
  isScreenSharing: boolean;
  /** `null` enquanto ninguém pediu para conectar um celular nesta chamada. */
  companion: CallCompanionSnapshot | null;
  startedAt: number;
  error: string | null;
  diagnostics?: CallDiagnosticsSummary | undefined;
}

export interface PeerConnectionEntry {
  remoteUserId: string;
  remoteSessionId: string;
  pc: RTCPeerConnection;
  makingOffer: boolean;
  offeredAt: number;
  /** Última rota (candidato ICE) que o navegador encontrou para esta conexão. */
  routeFoundAt: number;
  isRollingBack: boolean;
  ignoreOffer: boolean;
  polite: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  audioSender: RTCRtpSender | null;
  audioTransceiver: RTCRtpTransceiver | null;
  cameraSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
  remoteAudioStream: MediaStream | null;
  remoteCameraStream: MediaStream | null;
  remoteScreenStream: MediaStream | null;
  expectedCameraStreamId: string | null;
  expectedScreenStreamId: string | null;
  watchdogTimer: ReturnType<typeof setTimeout> | null;
  negotiationAttempts: number;
  lastRecoveryAt: number;
  createdAt: number;
  connectedAt: number | null;
  everConnected: boolean;
  everFailed: boolean;
  watchdogExhausted: boolean;
  lastDiagnostics: PeerCallDiagnostics | null;
  mediaWindow: MediaWindowReader;
}

export interface VoiceCallManagerOptions {
  client: CoditSupabaseClient;
  callId?: string;
  conversationId: string;
  conversationTitle: string;
  isGroup: boolean;
  localUser: CallUserIdentity;
  allowedMemberIds: ReadonlyArray<string>;
  onStateChange: (snapshot: VoiceCallSnapshot) => void;
  onCallTimeout?: (reason: "missed" | "timeout") => void;
  /** A mesma conta entrou nesta chamada por outro aparelho. */
  onSuperseded?: () => void;
  /** Todos os outros membros recusaram antes de alguém atender. */
  onDeclined?: () => void;
}

export const PENDING_SIGNAL_TTL_MS = 30_000;
export const PENDING_SIGNAL_MAX_PER_SESSION = 64;
export const NEGOTIATION_WATCHDOG_MS = 8_000;
/** Queda recém-percebida costuma ser troca de rede: refaz a rota sem esperar o ciclo cheio. */
export const DROPPED_ROUTE_RETRY_MS = 2_000;
export const NEGOTIATION_MAX_ATTEMPTS = 4;
/**
 * No Chrome, desfazer uma oferta recém-criada trava a coleta de rotas da conexão
 * para sempre (medido: 15 de 40 conectam sem esperar; todas, depois da primeira
 * rota). O teto cobre a renegociação que não precisa coletar nada.
 */
export const ROLLBACK_SETTLE_MAX_MS = 300;
export const ROLLBACK_SETTLE_STEP_MS = 10;
/** Esgotadas as tentativas rápidas, insiste nesse ritmo enquanto a pessoa estiver na sala. */
export const NEGOTIATION_SLOW_RETRY_MS = 30_000;
/** Quanto esperar por quem sumiu da sala sem desligar (troca de rede, app suspenso). */
export const PEER_ABSENCE_GRACE_MS = 25_000;
/** Intervalo mínimo entre retomadas forçadas da mesma conexão. */
export const PEER_RECOVERY_MIN_INTERVAL_MS = 3_000;
export const SIGNAL_SEND_MAX_ATTEMPTS = 3;
export const DIAGNOSTICS_POLL_INTERVAL_MS = 2_500;

export function isPolitePeer(
  localSessionKey: string,
  remoteSessionKey: string,
): boolean {
  return localSessionKey < remoteSessionKey;
}

export function createSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

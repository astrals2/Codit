"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CallAudioDevices } from "@/components/messaging/audio-device-list";
import {
  CallButton,
  CallIcon,
  MicrophoneControl,
} from "@/components/messaging/call-controls";
import { UserAvatar } from "@/components/social/user-avatar";
import type { VoiceCallSnapshot } from "@/modules/messaging/voice-call-manager";

const DEVICES_ID = "codit-call-stage-devices";

type PipCorner = "br" | "bl" | "tr";

interface VideoFeedItem {
  key: string;
  kind: "screen" | "camera";
  isLocal: boolean;
  userId: string;
  label: string;
  stream: MediaStream;
  mirror: boolean;
}

function formatElapsedTime(startedAt: number, nowMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatRemainingSeconds(deadlineMs: number, nowMs: number): string {
  const remaining = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function StreamVideoElement({
  stream,
  mirror,
  objectFit,
  className,
  videoRefExternal,
}: {
  stream: MediaStream;
  mirror?: boolean;
  objectFit: "cover" | "contain";
  className?: string;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const targetRef = videoRefExternal ?? internalRef;

  useEffect(() => {
    const element = targetRef.current;
    if (!element) {
      return;
    }
    element.srcObject = stream;
    void element.play().catch(() => undefined);

    return () => {
      element.srcObject = null;
    };
  }, [stream, targetRef]);

  return (
    <video
      ref={targetRef}
      autoPlay
      playsInline
      muted
      className={`h-full w-full bg-black ${
        objectFit === "contain" ? "object-contain" : "object-cover"
      } ${mirror ? "-scale-x-100" : ""} ${className ?? ""}`}
    />
  );
}

function PrimaryVideoCard({
  feed,
  speaking,
  compact,
  onPin,
}: {
  feed: VideoFeedItem;
  speaking: boolean;
  compact?: boolean;
  onPin?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // Prévia da própria tela dentro do app captura a si mesma (efeito túnel/corrompido).
  const hideLivePreview = feed.isLocal && feed.kind === "screen";

  function handleFullscreen() {
    const element = videoRef.current;
    if (element && typeof element.requestFullscreen === "function") {
      void element.requestFullscreen().catch(() => undefined);
    }
  }

  return (
    <div
      className={`relative overflow-hidden rounded-lg border bg-black  transition-colors ${
        speaking
          ? "border-[var(--status-success)]/80 ring-2 ring-[var(--status-success)]/30"
          : "border-white/15"
      }`}
    >
      <div
        className={`relative w-full bg-black ${
          compact ? "h-[min(15vh,9rem)]" : "h-[min(28vh,18rem)]"
        }`}
      >
        {hideLivePreview ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-4 text-center text-white/80">
            <CallIcon name="screen" size={28} />
            <p className="text-sm font-semibold">Você está compartilhando sua tela</p>
            <p className="text-[11px] text-white/60">
              A prévia fica oculta para evitar o efeito de espelho infinito.
            </p>
          </div>
        ) : (
          <StreamVideoElement
            stream={feed.stream}
            mirror={feed.mirror}
            objectFit={feed.kind === "screen" ? "contain" : "cover"}
            videoRefExternal={videoRef}
          />
        )}

        {/* Barra superior translúcida */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-black/60 px-3 py-1.5 text-[11px] text-white">
          <span className="flex min-w-0 items-center gap-1.5 font-semibold">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                feed.kind === "screen"
                  ? "bg-[var(--status-error)]"
                  : "bg-[var(--status-success)]"
              }`}
            />
            <span className="truncate">{feed.label}</span>
          </span>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            {onPin ? (
              <button
                type="button"
                onClick={onPin}
                className="rounded-lg border border-white/15 bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20"
              >
                Destacar
              </button>
            ) : null}
            {hideLivePreview ? null : (
              <button
                type="button"
                onClick={handleFullscreen}
                className="rounded-lg border border-white/15 bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs transition-colors hover:bg-white/20"
              >
                Tela cheia
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface CallStagePanelProps {
  activeCall: VoiceCallSnapshot;
  currentUserId: string;
  callError: string | null;
  isOutgoingRinging?: boolean;
  ringingDeadlineMs?: number | null;
  targetPeer?: {
    fullName: string;
    username?: string | null;
    avatarUrl?: string | null;
  } | null;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera: () => Promise<void>;
  onSwitchCamera: () => Promise<void>;
  onToggleScreenShare: () => Promise<void>;
  onRetryMicrophone: () => Promise<void>;
  onLeaveCall: () => Promise<void>;
  onDismissError: () => void;
  /** Atalhos extras (ex.: estudar/programar junto e foco), mostrados quando a chamada não está recolhida. */
  extras?: ReactNode;
}

export function CallStagePanel({
  activeCall,
  currentUserId,
  callError,
  isOutgoingRinging = false,
  ringingDeadlineMs = null,
  targetPeer = null,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onSwitchCamera,
  onToggleScreenShare,
  onRetryMicrophone,
  onLeaveCall,
  onDismissError,
  extras = null,
}: CallStagePanelProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pinnedFeedKey, setPinnedFeedKey] = useState<string | null>(null);
  const [stageCollapsed, setStageCollapsed] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [pipCorner, setPipCorner] = useState<PipCorner>("br");
  const [pipExpanded, setPipExpanded] = useState(false);
  const [retryingMic, setRetryingMic] = useState(false);
  const [togglingCamera, setTogglingCamera] = useState(false);
  const [switchingCamera, setSwitchingCamera] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const speakingSet = new Set(activeCall.speakingUserIds);
  const videoFeeds: VideoFeedItem[] = [];

  for (const [
    remoteUserId,
    stream,
  ] of activeCall.remoteScreenStreams.entries()) {
    const participant = activeCall.participants.find(
      (item) => item.userId === remoteUserId,
    );
    videoFeeds.push({
      key: `screen:${remoteUserId}`,
      kind: "screen",
      isLocal: false,
      userId: remoteUserId,
      label: participant
        ? `Tela de ${participant.fullName}`
        : "Tela compartilhada",
      stream,
      mirror: false,
    });
  }

  if (activeCall.localScreenStream) {
    videoFeeds.push({
      key: "screen:local",
      kind: "screen",
      isLocal: true,
      userId: currentUserId,
      label: "Sua tela",
      stream: activeCall.localScreenStream,
      mirror: false,
    });
  }

  for (const [
    remoteUserId,
    stream,
  ] of activeCall.remoteCameraStreams.entries()) {
    const participant = activeCall.participants.find(
      (item) => item.userId === remoteUserId,
    );
    videoFeeds.push({
      key: `camera:${remoteUserId}`,
      kind: "camera",
      isLocal: false,
      userId: remoteUserId,
      label: participant ? participant.fullName : "Câmera remota",
      stream,
      mirror: false,
    });
  }

  const localCameraFeed: VideoFeedItem | null = activeCall.localCameraStream
    ? {
        key: "camera:local",
        kind: "camera",
        isLocal: true,
        userId: currentUserId,
        label: "Sua câmera",
        stream: activeCall.localCameraStream,
        mirror: activeCall.cameraFacingMode === "user",
      }
    : null;

  if (localCameraFeed) {
    videoFeeds.push(localCameraFeed);
  }

  const nonLocalCameraFeeds = videoFeeds.filter(
    (feed) => feed.key !== "camera:local",
  );
  const showLocalAsPip = Boolean(
    localCameraFeed &&
    nonLocalCameraFeeds.length > 0 &&
    pinnedFeedKey !== "camera:local",
  );

  const stageFeeds = showLocalAsPip ? nonLocalCameraFeeds : videoFeeds;
  const pinnedFeed =
    stageFeeds.find((feed) => feed.key === pinnedFeedKey) ?? null;

  const hasScreenFeed = stageFeeds.some((feed) => feed.kind === "screen");
  const primaryFeed =
    pinnedFeed ??
    (hasScreenFeed
      ? (stageFeeds.find((feed) => feed.kind === "screen") ?? stageFeeds[0])
      : stageFeeds.length === 1
        ? stageFeeds[0]
        : null);

  const isMultiCameraGrid = !primaryFeed && stageFeeds.length > 1;
  const isWaitingForPeers = activeCall.participants.length <= 1;
  const hasAnyVideo = videoFeeds.length > 0;

  const callModeLabel =
    activeCall.isScreenSharing || activeCall.remoteScreenStreams.size > 0
      ? "Tela ativa"
      : activeCall.isCameraEnabled || activeCall.remoteCameraStreams.size > 0
        ? "Chamada de vídeo"
        : "Chamada de voz";

  function cyclePipCorner() {
    setPipCorner((current) =>
      current === "br" ? "bl" : current === "bl" ? "tr" : "br",
    );
  }

  async function handleRetryMicClick() {
    setRetryingMic(true);
    try {
      await onRetryMicrophone();
    } finally {
      setRetryingMic(false);
    }
  }

  async function handleCameraClick() {
    setTogglingCamera(true);
    try {
      await onToggleCamera();
    } finally {
      setTogglingCamera(false);
    }
  }

  async function handleSwitchCameraClick() {
    setSwitchingCamera(true);
    try {
      await onSwitchCamera();
    } finally {
      setSwitchingCamera(false);
    }
  }

  const pipPositionClass =
    pipCorner === "br"
      ? "bottom-2.5 right-2.5"
      : pipCorner === "bl"
        ? "bottom-2.5 left-2.5"
        : "top-10 right-2.5";

  const statusLabel =
    activeCall.status !== "connected"
      ? "Conectando sala..."
      : isWaitingForPeers
        ? isOutgoingRinging
          ? "Chamando..."
          : "Aguardando participante"
        : activeCall.mediaStatus === "failed"
          ? "Falha de rede. Tentando de novo..."
          : activeCall.mediaStatus !== "connected"
            ? "Conectando áudio..."
            : callModeLabel;

  const controls = (
    <div
      role="toolbar"
      aria-label="Controles da chamada"
      className="mx-auto flex max-w-full flex-wrap items-center justify-center gap-2"
    >
      <MicrophoneControl
        hasMicrophone={activeCall.hasMicrophone}
        isMuted={activeCall.isMuted}
        onToggleMute={onToggleMute}
        devicesId={DEVICES_ID}
        devicesOpen={devicesOpen}
        onToggleDevices={() => setDevicesOpen((open) => !open)}
      />
      <CallButton
        icon={activeCall.isDeafened ? "headphonesOff" : "headphones"}
        tone={activeCall.isDeafened ? "off" : "idle"}
        label={
          activeCall.isDeafened ? "Voltar a ouvir" : "Silenciar áudio recebido"
        }
        onClick={onToggleDeafen}
      />
      <CallButton
        icon={activeCall.isCameraEnabled ? "camera" : "cameraOff"}
        tone={activeCall.isCameraEnabled ? "on" : "idle"}
        label={activeCall.isCameraEnabled ? "Desligar vídeo" : "Ligar vídeo"}
        disabled={togglingCamera}
        onClick={() => void handleCameraClick()}
      />
      {activeCall.isCameraEnabled ? (
        <CallButton
          icon="flip"
          label="Virar câmera"
          disabled={switchingCamera}
          onClick={() => void handleSwitchCameraClick()}
        />
      ) : null}
      <CallButton
        icon="screen"
        tone={activeCall.isScreenSharing ? "on" : "idle"}
        label={activeCall.isScreenSharing ? "Parar tela" : "Compartilhar tela"}
        onClick={() => void onToggleScreenShare()}
      />
      <CallButton
        icon="hangup"
        tone="danger"
        wide
        label={
          isWaitingForPeers && isOutgoingRinging
            ? "Cancelar chamada"
            : "Encerrar chamada"
        }
        onClick={() => void onLeaveCall()}
      />
    </div>
  );

  return (
    <section
      aria-label="Painel de chamada de voz, vídeo e tela"
      className="mx-3 mt-2 flex max-h-[66vh] shrink-0 flex-col gap-2 overflow-y-auto codit-code-surface rounded-xl p-2.5 sm:mx-4"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-xs">
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              isWaitingForPeers
                ? "bg-[var(--accent-primary)] motion-safe:animate-pulse"
                : "bg-[var(--status-success)]"
            }`}
          />
          <span role="status" className="truncate font-semibold">
            {statusLabel}
          </span>
          <span className="font-mono tabular-nums text-white/70">
            {isWaitingForPeers && isOutgoingRinging && ringingDeadlineMs
              ? formatRemainingSeconds(ringingDeadlineMs, nowMs)
              : formatElapsedTime(activeCall.startedAt, nowMs)}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label="Diagnóstico da conexão"
            title="Diagnóstico da conexão"
            aria-expanded={diagnosticsOpen}
            onClick={() => {
              setDiagnosticsOpen((prev) => !prev);
              setStageCollapsed(false);
            }}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/15 ${
              activeCall.diagnostics?.failureHint
                ? "text-[var(--status-warning)]"
                : "text-white/70"
            }`}
          >
            <CallIcon name="signal" size={16} />
          </button>
          <button
            type="button"
            aria-label={
              stageCollapsed ? "Expandir chamada" : "Minimizar chamada"
            }
            title={stageCollapsed ? "Expandir chamada" : "Minimizar chamada"}
            aria-expanded={!stageCollapsed}
            onClick={() => setStageCollapsed((prev) => !prev)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-white/70 hover:bg-white/15"
          >
            <CallIcon name={stageCollapsed ? "expand" : "collapse"} size={16} />
          </button>
        </div>
      </div>

      {/* Aviso não-bloqueante de modo escuta */}
      {!activeCall.hasMicrophone && activeCall.micWarning ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent-primary)]"
        >
          <span className="min-w-0 flex-1">
            <strong>Modo escuta:</strong> {activeCall.micWarning}
          </span>
          <button
            type="button"
            disabled={retryingMic}
            onClick={() => void handleRetryMicClick()}
            className="shrink-0 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-primary-fg)] hover:bg-[var(--status-warning)] disabled:opacity-60"
          >
            {retryingMic ? "Verificando..." : "Ativar microfone"}
          </button>
        </div>
      ) : null}

      {/* Erros de mídia ou sinalização */}
      {callError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--status-error)]/40 bg-[var(--status-error)]/15 px-3 py-2 text-xs text-[var(--status-error)]"
        >
          <span>{callError}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="shrink-0 font-semibold text-white underline-offset-2 hover:underline"
          >
            Ocultar
          </button>
        </div>
      ) : null}

      {extras && !stageCollapsed ? extras : null}

      {/* B6: Painel recolhível de diagnóstico da chamada (RTCPeerConnection.getStats) */}
      {diagnosticsOpen && !stageCollapsed ? (
        <div
          aria-label="Diagnóstico técnico da chamada"
          className="space-y-2 rounded-xl border border-white/15 bg-black/35 p-3 text-xs text-[var(--text-primary)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white">Diagnóstico WebRTC</span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                activeCall.diagnostics?.hasTurnConfigured
                  ? "bg-[var(--status-success)]/20 text-[var(--status-success)]"
                  : "bg-[var(--status-warning)]/20 text-[var(--status-warning)]"
              }`}
            >
              TURN:{" "}
              {activeCall.diagnostics?.hasTurnConfigured
                ? "configurado"
                : "ausente (só STUN)"}
            </span>
          </div>

          {activeCall.diagnostics?.failureHint ? (
            <p
              role="status"
              className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/15 px-2.5 py-1.5 text-[11px] text-[var(--status-warning)]"
            >
              {activeCall.diagnostics.failureHint}
            </p>
          ) : null}

          {!activeCall.diagnostics ||
          activeCall.diagnostics.peers.length === 0 ? (
            <p className="text-[11px] text-[var(--text-muted)]">
              Aguardando conexão peer-to-peer para coletar métricas ICE.
            </p>
          ) : (
            <ul className="space-y-2">
              {activeCall.diagnostics.peers.map((peer) => (
                <li
                  key={peer.remoteUserId}
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-white">
                      {peer.remoteLabel}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      ICE: {peer.iceConnectionState} · Conn:{" "}
                      {peer.connectionState}
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] text-[var(--text-secondary)] sm:grid-cols-4">
                    <span>
                      Candidato:{" "}
                      <strong className="text-white">
                        {peer.candidateType}
                      </strong>
                    </span>
                    <span>
                      Relay/TURN:{" "}
                      <strong className="text-white">
                        {peer.usingTurn ? "Sim" : "Não"}
                      </strong>
                    </span>
                    <span>
                      Perda:{" "}
                      <strong className="text-white">
                        {peer.packetLossPct !== null
                          ? `${peer.packetLossPct}% (${peer.packetsLost ?? 0})`
                          : "—"}
                      </strong>
                    </span>
                    <span>
                      Latência:{" "}
                      <strong className="text-white">
                        {peer.rttMs !== null ? `${peer.rttMs} ms` : "—"}
                      </strong>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {/* Palco responsivo de vídeo e tela com PiP local flutuante */}
      {hasAnyVideo && !stageCollapsed ? (
        <div className="space-y-2">
          {videoFeeds.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {isMultiCameraGrid ? null : (
                <button
                  type="button"
                  onClick={() => setPinnedFeedKey(null)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    pinnedFeedKey === null
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                      : "border-white/15 bg-white/10 text-[var(--text-primary)] hover:bg-white/20"
                  }`}
                >
                  Automático
                </button>
              )}
              {videoFeeds.map((feed) => (
                <button
                  key={feed.key}
                  type="button"
                  onClick={() =>
                    setPinnedFeedKey((prev) =>
                      prev === feed.key ? null : feed.key,
                    )
                  }
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    pinnedFeedKey === feed.key ||
                    (pinnedFeedKey === null && primaryFeed?.key === feed.key)
                      ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                      : "border-white/15 bg-white/10 text-[var(--text-primary)] hover:bg-white/20"
                  }`}
                >
                  {feed.label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="relative">
            {isMultiCameraGrid ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {stageFeeds.map((feed) => (
                  <PrimaryVideoCard
                    key={feed.key}
                    feed={feed}
                    compact
                    speaking={speakingSet.has(feed.userId)}
                    onPin={() => setPinnedFeedKey(feed.key)}
                  />
                ))}
              </div>
            ) : primaryFeed ? (
              <PrimaryVideoCard
                feed={primaryFeed}
                speaking={speakingSet.has(primaryFeed.userId)}
              />
            ) : null}

            {/* PiP local flutuante e ajustável */}
            {showLocalAsPip && localCameraFeed ? (
              <div
                className={`absolute z-10 overflow-hidden rounded-xl border border-white/25 bg-black  transition-all ${pipPositionClass} ${
                  pipExpanded ? "w-40 sm:w-52" : "w-28 sm:w-36"
                }`}
              >
                <div className="relative aspect-video w-full">
                  <StreamVideoElement
                    stream={localCameraFeed.stream}
                    mirror={localCameraFeed.mirror}
                    objectFit="cover"
                  />

                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-[var(--bg-canvas)]/80 px-1.5 py-1">
                    <span className="truncate text-[11px] font-semibold text-white">
                      Você
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={cyclePipCorner}
                        title="Mover posição da câmera"
                        aria-label="Mover posição da câmera"
                        className="rounded bg-black/60 px-1 py-0.5 text-[11px] font-bold text-white hover:bg-white/25"
                      >
                        Pos
                      </button>
                      <button
                        type="button"
                        onClick={() => setPipExpanded((prev) => !prev)}
                        title={pipExpanded ? "Reduzir PiP" : "Ampliar PiP"}
                        aria-label={pipExpanded ? "Reduzir PiP" : "Ampliar PiP"}
                        className="rounded bg-black/60 px-1 py-0.5 text-[11px] font-bold text-white hover:bg-white/25"
                      >
                        {pipExpanded ? "-" : "+"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPinnedFeedKey("camera:local")}
                        title="Ampliar sua câmera no palco principal"
                        aria-label="Ampliar sua câmera no palco principal"
                        className="rounded bg-black/60 px-1 py-0.5 text-[11px] font-bold text-white hover:bg-white/25"
                      >
                        Foco
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {stageCollapsed ? null : (
        <ul
          aria-label="Participantes na chamada"
          className="codit-no-scrollbar flex shrink-0 justify-center gap-3 overflow-x-auto px-1 py-1"
        >
          {isWaitingForPeers && isOutgoingRinging ? (
            <li className="flex w-20 shrink-0 flex-col items-center gap-1">
              <span className="relative inline-flex">
                <span
                  aria-hidden="true"
                  className="absolute -inset-1 rounded-full border border-white/40 motion-safe:animate-ping"
                />
                <UserAvatar
                  name={targetPeer?.fullName ?? activeCall.conversationTitle}
                  username={targetPeer?.username ?? undefined}
                  avatarUrl={targetPeer?.avatarUrl ?? null}
                  size="md"
                  className="rounded-full opacity-70"
                />
              </span>
              <span className="w-full truncate text-center text-[11px] text-white/70">
                {targetPeer?.fullName ?? activeCall.conversationTitle}
              </span>
            </li>
          ) : null}
          {activeCall.participants.map((participant) => {
            const speaking = speakingSet.has(participant.userId);
            const isLocal = participant.userId === currentUserId;
            const name = isLocal ? "Você" : participant.fullName;
            const states = [
              participant.muted ? "sem microfone" : "",
              participant.screenSharing ? "compartilhando tela" : "",
              speaking ? "falando" : "",
            ].filter(Boolean);
            return (
              <li
                key={participant.userId}
                title={[`@${participant.username}`, ...states].join(" · ")}
                className="flex w-20 shrink-0 flex-col items-center gap-1"
              >
                <span
                  className={`relative inline-flex rounded-full p-0.5 ring-2 transition-shadow ${
                    speaking
                      ? "ring-[var(--status-success)]"
                      : "ring-transparent"
                  }`}
                >
                  <UserAvatar
                    name={participant.fullName}
                    username={participant.username}
                    avatarUrl={participant.avatarUrl}
                    size="md"
                    className="rounded-full"
                  />
                  {participant.muted ? (
                    <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-error)]">
                      <CallIcon name="micOff" size={12} />
                    </span>
                  ) : null}
                </span>
                <span className="w-full truncate text-center text-[11px] font-medium">
                  {name}
                </span>
                {states.length ? (
                  <span className="sr-only">{states.join(", ")}</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="sticky bottom-0 codit-code-surface bg-[var(--bg-code)] pt-0.5">
        {devicesOpen ? (
          <CallAudioDevices
            id={DEVICES_ID}
            microphoneLabel={activeCall.microphoneLabel}
          />
        ) : null}
        {controls}
      </div>
    </section>
  );
}

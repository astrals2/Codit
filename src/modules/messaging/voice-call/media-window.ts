/**
 * Mídia medida por janela: compara duas leituras de `getStats()` da mesma conexão.
 * Os contadores do WebRTC são acumulados desde o início da chamada, então só a
 * diferença mostra como a conexão está agora.
 */
export interface VideoFlow {
  kind: "camera" | "screen";
  kbps: number;
  fps: number | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  /** Só no envio: o que segura a qualidade, fora o limite que o próprio Codit pôs. */
  limitation: "none" | "cpu" | "bandwidth" | "other" | null;
  /** Só na recepção: quadros descartados e travadas nesta janela. */
  droppedFrames: number;
  freezes: number;
}

export interface PeerMediaWindow {
  sendKbps: number;
  receiveKbps: number;
  sendLossPct: number | null;
  receiveLossPct: number | null;
  sent: VideoFlow[];
  received: VideoFlow[];
}

export type StatsEntry = Record<string, unknown>;

interface Counters {
  bytes: number;
  packets: number;
  lost: number;
  dropped: number;
  freezes: number;
}

/** Duas leituras muito próximas dão taxa sem sentido: a janela anterior continua valendo. */
const MIN_WINDOW_MS = 1_000;
/** O vídeo começa pequeno e cresce enquanto o navegador mede a rede. */
const RAMP_UP_MS = 20_000;

export interface LocalVideoLimits {
  /** Faixas de tela; qualquer outro vídeo é câmera. */
  screenTrackIds: ReadonlySet<string>;
  /** Teto de envio em vigor, por faixa local. */
  capBpsByTrack: ReadonlyMap<string, number>;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readCounters(entry: StatsEntry): Counters {
  return {
    bytes: num(entry.bytesSent) ?? num(entry.bytesReceived) ?? 0,
    packets: num(entry.packetsReceived) ?? 0,
    lost: Math.max(0, num(entry.packetsLost) ?? 0),
    dropped: num(entry.framesDropped) ?? 0,
    freezes: num(entry.freezeCount) ?? 0,
  };
}

/**
 * O navegador também responde "bandwidth" quando quem segura é o nosso teto, ou nos
 * primeiros segundos. Só é a internet se a meta ficou abaixo da metade do teto.
 */
function readLimitation(
  entry: StatsEntry,
  capBps: number | undefined,
  isRampingUp: boolean,
): VideoFlow["limitation"] {
  const reason = entry.qualityLimitationReason;
  if (reason === "bandwidth") {
    const target = num(entry.targetBitrate);
    const isNearCap = capBps !== undefined && target !== null && target >= capBps / 2;
    return isRampingUp || isNearCap ? "none" : "bandwidth";
  }
  return reason === "none" || reason === "cpu" || reason === "other" ? reason : null;
}

export class MediaWindowReader {
  private previous = new Map<string, Counters>();
  private previousAt: number | null = null;
  private current: PeerMediaWindow | null = null;
  private readonly firstSeenAt = new Map<string, number>();

  read(
    reports: readonly StatsEntry[],
    now: number,
    { screenTrackIds, capBpsByTrack }: LocalVideoLimits,
  ): PeerMediaWindow | null {
    const elapsedMs = this.previousAt === null ? null : now - this.previousAt;
    if (elapsedMs !== null && elapsedMs < MIN_WINDOW_MS) return this.current;

    const byId = new Map(reports.map((entry) => [String(entry.id), entry]));
    const nextCounters = new Map<string, Counters>();
    const window: PeerMediaWindow = {
      sendKbps: 0,
      receiveKbps: 0,
      sendLossPct: null,
      receiveLossPct: null,
      sent: [],
      received: [],
    };
    let receivedPackets = 0;
    let lostPackets = 0;

    for (const entry of reports) {
      if (entry.type === "remote-inbound-rtp") {
        const fraction = num(entry.fractionLost);
        if (fraction !== null) {
          window.sendLossPct = Math.max(window.sendLossPct ?? 0, Math.round(fraction * 1000) / 10);
        }
        continue;
      }
      const isSent = entry.type === "outbound-rtp";
      if (!isSent && entry.type !== "inbound-rtp") continue;

      const id = String(entry.id);
      const counters = readCounters(entry);
      nextCounters.set(id, counters);
      const firstSeenAt = this.firstSeenAt.get(id) ?? now;
      this.firstSeenAt.set(id, firstSeenAt);
      const before = this.previous.get(id);
      if (elapsedMs === null || !before) continue;

      const kbps = Math.max(0, Math.round(((counters.bytes - before.bytes) * 8) / elapsedMs));
      if (isSent) window.sendKbps += kbps;
      else {
        window.receiveKbps += kbps;
        receivedPackets += Math.max(0, counters.packets - before.packets);
        lostPackets += Math.max(0, counters.lost - before.lost);
      }
      if (entry.kind !== "video") continue;

      const trackId = isSent
        ? byId.get(String(entry.mediaSourceId))?.trackIdentifier
        : entry.trackIdentifier;
      const mimeType = byId.get(String(entry.codecId))?.mimeType;
      (isSent ? window.sent : window.received).push({
        kind: screenTrackIds.has(String(trackId)) ? "screen" : "camera",
        kbps,
        fps: num(entry.framesPerSecond),
        width: num(entry.frameWidth),
        height: num(entry.frameHeight),
        codec: typeof mimeType === "string" ? mimeType.replace(/^video\//i, "") : null,
        limitation: isSent
          ? readLimitation(entry, capBpsByTrack.get(String(trackId)), now - firstSeenAt < RAMP_UP_MS)
          : null,
        droppedFrames: isSent ? 0 : Math.max(0, counters.dropped - before.dropped),
        freezes: isSent ? 0 : Math.max(0, counters.freezes - before.freezes),
      });
    }

    const totalPackets = receivedPackets + lostPackets;
    if (totalPackets > 0) {
      window.receiveLossPct = Math.round((lostPackets / totalPackets) * 1000) / 10;
    }
    this.previous = nextCounters;
    this.previousAt = now;
    this.current = elapsedMs === null ? null : window;
    return this.current;
  }
}

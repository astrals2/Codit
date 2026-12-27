import {
  bitrateCeilingKbps,
  initialAdaptiveState,
  QUALITY_PLANS,
  stepAdaptiveBitrate,
  type AdaptiveState,
  type CallQualityPreset,
  type VideoKind,
  type VideoTarget,
} from "@/modules/messaging/voice-call/quality-presets";
import type { PeerConnectionEntry } from "@/modules/messaging/voice-call/voice-call-types";

export interface QualityControllerHost {
  peers: () => ReadonlyMap<string, PeerConnectionEntry>;
  localTrack: (kind: VideoKind) => MediaStreamTrack | null;
  preset: () => CallQualityPreset;
}

const KINDS: readonly VideoKind[] = ["camera", "screen"];

function senderOf(entry: PeerConnectionEntry, kind: VideoKind): RTCRtpSender | null {
  return kind === "camera" ? entry.cameraSender : entry.screenSender;
}

async function limitSender(
  sender: RTCRtpSender,
  kbps: number,
  fps: number,
  target: VideoTarget,
): Promise<boolean> {
  const parameters = sender.getParameters();
  // Sem negociação terminada ainda não há o que limitar; a próxima leitura repete.
  if (!parameters.encodings?.length) return false;
  parameters.encodings = parameters.encodings.map((encoding) => ({
    ...encoding,
    maxBitrate: kbps * 1000,
    maxFramerate: fps,
  }));
  parameters.degradationPreference = target.degradation;
  await sender.setParameters(parameters);
  return true;
}

/** Pede à captura o tamanho do preset, sem abrir o seletor de tela de novo. */
async function tuneTrack(track: MediaStreamTrack, target: VideoTarget): Promise<void> {
  if ("contentHint" in track) track.contentHint = target.hint;
  await track.applyConstraints({
    width: { ideal: target.width, max: target.width },
    height: { ideal: target.height, max: target.height },
    frameRate: { ideal: target.fps, max: target.fps },
  });
}

/**
 * Ajusta o envio de vídeo ao preset, ao número de pessoas e à rede. Nunca toca no
 * áudio: baixar o vídeo é justamente o que deixa banda para a voz.
 */
export class CallQualityController {
  private readonly states = new Map<string, AdaptiveState>();
  private readonly applied = new WeakMap<RTCRtpSender, string>();
  private readonly tuned = new WeakMap<MediaStreamTrack, CallQualityPreset>();

  constructor(private readonly host: QualityControllerHost) {}

  /** Preset novo, vídeo novo ou alguém entrou: aplica sem esperar a próxima leitura. */
  async apply(): Promise<void> {
    await this.run(false);
  }

  /** Chamado a cada leitura do diagnóstico. */
  async tick(): Promise<void> {
    await this.run(true);
  }

  private async run(advance: boolean): Promise<void> {
    const preset = this.host.preset();
    const plan = QUALITY_PLANS[preset];
    const active = new Set(KINDS.filter((kind) => this.host.localTrack(kind) !== null));
    const peers = [...this.host.peers()];
    const jobs: Promise<void>[] = [];

    for (const kind of active) {
      const target = plan[kind];
      const track = this.host.localTrack(kind);
      if (track && this.tuned.get(track) !== preset) {
        this.tuned.set(track, preset);
        jobs.push(tuneTrack(track, target));
      }
      const ceiling = bitrateCeilingKbps(preset, kind, peers.length, active);

      for (const [userId, entry] of peers) {
        const sender = senderOf(entry, kind);
        if (!sender) continue;
        const key = `${userId}:${entry.remoteSessionId}:${kind}:${preset}`;
        let state = this.states.get(key) ?? initialAdaptiveState(ceiling);
        const media = entry.lastDiagnostics?.media;
        if (advance && media) {
          state = stepAdaptiveBitrate(
            state,
            {
              lossPct: media.sendLossPct,
              rttMs: entry.lastDiagnostics?.rttMs ?? null,
              limitation: media.sent.find((flow) => flow.kind === kind)?.limitation ?? null,
            },
            target.minKbps,
            ceiling,
          );
        }
        this.states.set(key, state);

        const kbps = Math.min(state.kbps, ceiling);
        const fps = state.halfFps ? Math.ceil(target.fps / 2) : target.fps;
        const signature = `${preset}:${kbps}:${fps}`;
        // Publicar de novo recoloca o limite fixo, então `apply` nunca confia na memória.
        if (advance && this.applied.get(sender) === signature) continue;
        jobs.push(
          limitSender(sender, kbps, fps, target).then((isSet) => {
            if (isSet) this.applied.set(sender, signature);
          }),
        );
      }
    }
    // Navegador que não aceita um ajuste segue com o limite fixo já aplicado.
    await Promise.allSettled(jobs);
  }
}

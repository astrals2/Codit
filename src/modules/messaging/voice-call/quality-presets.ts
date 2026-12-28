export const CALL_QUALITY_PRESETS = ["auto", "text", "motion", "saver", "high"] as const;
export type CallQualityPreset = (typeof CALL_QUALITY_PRESETS)[number];
export type VideoKind = "camera" | "screen";

export interface VideoTarget {
  maxKbps: number;
  minKbps: number;
  fps: number;
  width: number;
  height: number;
  hint: "motion" | "detail" | "text";
  degradation: RTCDegradationPreference;
}

interface PresetPlan {
  /** Envio total somando todas as pessoas: a chamada é ponto a ponto, uma cópia por pessoa. */
  uploadKbps: number;
  camera: VideoTarget;
  screen: VideoTarget;
}

const P360 = { width: 640, height: 360 };
const P720 = { width: 1280, height: 720 };
const P1080 = { width: 1920, height: 1080 };

/** Metas de negociação: rede, aparelho e navegador podem entregar menos. */
export const QUALITY_PLANS: Record<CallQualityPreset, PresetPlan> = {
  auto: {
    uploadKbps: 5_000,
    camera: { ...P720, maxKbps: 1_500, minKbps: 120, fps: 24, hint: "motion", degradation: "balanced" },
    screen: { ...P1080, maxKbps: 2_000, minKbps: 250, fps: 15, hint: "detail", degradation: "maintain-resolution" },
  },
  text: {
    uploadKbps: 6_000,
    camera: { ...P360, maxKbps: 500, minKbps: 100, fps: 15, hint: "motion", degradation: "balanced" },
    screen: { ...P1080, maxKbps: 3_000, minKbps: 300, fps: 15, hint: "text", degradation: "maintain-resolution" },
  },
  motion: {
    uploadKbps: 8_000,
    camera: { ...P360, maxKbps: 600, minKbps: 100, fps: 24, hint: "motion", degradation: "maintain-framerate" },
    screen: { ...P720, maxKbps: 4_000, minKbps: 500, fps: 60, hint: "motion", degradation: "maintain-framerate" },
  },
  saver: {
    uploadKbps: 1_500,
    camera: { ...P360, maxKbps: 300, minKbps: 80, fps: 15, hint: "motion", degradation: "balanced" },
    screen: { ...P720, maxKbps: 600, minKbps: 150, fps: 10, hint: "detail", degradation: "maintain-resolution" },
  },
  high: {
    uploadKbps: 12_000,
    camera: { ...P1080, maxKbps: 2_500, minKbps: 300, fps: 30, hint: "motion", degradation: "balanced" },
    screen: { ...P1080, maxKbps: 6_000, minKbps: 600, fps: 60, hint: "detail", degradation: "balanced" },
  },
};

/** A tela leva a maior parte quando divide o envio com a câmera: é o que se lê. */
const SCREEN_SHARE_OF_BUDGET = 0.75;

/**
 * Teto por pessoa e por vídeo, dividindo o envio total entre quem está na chamada.
 * O piso vence a divisão: abaixo dele a imagem não serve para nada.
 */
export function bitrateCeilingKbps(
  preset: CallQualityPreset,
  kind: VideoKind,
  peerCount: number,
  activeKinds: ReadonlySet<VideoKind>,
): number {
  const plan = QUALITY_PLANS[preset];
  const target = plan[kind];
  const share =
    activeKinds.size < 2 ? 1 : kind === "screen" ? SCREEN_SHARE_OF_BUDGET : 1 - SCREEN_SHARE_OF_BUDGET;
  const perPeer = (plan.uploadKbps * share) / Math.max(1, peerCount);
  return Math.round(Math.max(target.minKbps, Math.min(target.maxKbps, perPeer)));
}

export interface LinkSample {
  lossPct: number | null;
  rttMs: number | null;
  limitation: "none" | "cpu" | "bandwidth" | "other" | null;
}

export interface AdaptiveState {
  kbps: number;
  /** Quadros pela metade enquanto o aparelho não dá conta. */
  halfFps: boolean;
  badStreak: number;
  goodStreak: number;
  /** Menor latência já vista nesta conexão: acima dela há fila no caminho. */
  bestRttMs: number | null;
}

const BAD_SAMPLES_TO_DROP = 2;
const GOOD_SAMPLES_TO_RAISE = 4;
const DROP_FACTOR = 0.7;
const RAISE_STEP = 0.15;
const QUEUE_RTT_MS = 60;

export function initialAdaptiveState(ceilingKbps: number): AdaptiveState {
  return { kbps: ceilingKbps, halfFps: false, badStreak: 0, goodStreak: 0, bestRttMs: null };
}

/**
 * Um passo por leitura. Cai rápido e sobe devagar: duas leituras ruins (ou uma
 * muito ruim) derrubam 30%; quatro boas seguidas devolvem 15% do teto.
 * Banda curta sem perda fica parada: o navegador já está medindo a rede. Perda sem
 * fila (Wi-Fi ruim) também: medido em 7% de perda, enviar menos não a reduziu.
 */
export function stepAdaptiveBitrate(
  state: AdaptiveState,
  sample: LinkSample,
  floorKbps: number,
  ceilingKbps: number,
): AdaptiveState {
  const loss = sample.lossPct ?? 0;
  const rtt = sample.rttMs ?? 0;
  const isCpu = sample.limitation === "cpu";
  const isSevere = loss >= 15;
  const bestRttMs =
    sample.rttMs === null
      ? state.bestRttMs
      : Math.min(state.bestRttMs ?? sample.rttMs, sample.rttMs);
  const hasQueue = bestRttMs !== null && rtt - bestRttMs >= QUEUE_RTT_MS;
  const isBad = isCpu || isSevere || (loss >= 5 && hasQueue) || rtt >= 600;
  const isGood = !isCpu && sample.limitation !== "bandwidth" && loss < 2 && rtt < 300;
  const kbps = Math.max(floorKbps, Math.min(state.kbps, ceilingKbps));

  if (isBad) {
    const badStreak = state.badStreak + 1;
    if (badStreak < BAD_SAMPLES_TO_DROP && !isSevere) {
      return { ...state, kbps, bestRttMs, badStreak, goodStreak: 0 };
    }
    return {
      kbps: isCpu ? kbps : Math.max(floorKbps, Math.round(kbps * DROP_FACTOR)),
      halfFps: state.halfFps || isCpu,
      bestRttMs,
      badStreak: 0,
      goodStreak: 0,
    };
  }
  if (!isGood) return { ...state, kbps, bestRttMs, badStreak: 0, goodStreak: 0 };

  const goodStreak = state.goodStreak + 1;
  if (goodStreak < GOOD_SAMPLES_TO_RAISE) {
    return { ...state, kbps, bestRttMs, badStreak: 0, goodStreak };
  }
  return {
    kbps: Math.min(ceilingKbps, Math.round(kbps + ceilingKbps * RAISE_STEP)),
    halfFps: false,
    bestRttMs,
    badStreak: 0,
    goodStreak: 0,
  };
}

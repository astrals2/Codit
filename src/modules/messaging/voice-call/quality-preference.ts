import {
  CALL_QUALITY_PRESETS,
  type CallQualityPreset,
} from "@/modules/messaging/voice-call/quality-presets";

const STORAGE_KEY = "codit:call-quality:v1";
const listeners = new Set<() => void>();
let memory: CallQualityPreset | null = null;

/** Preset escolhido neste aparelho: a rede e o processador são dele, não da conta. */
export function readCallQualityPreset(): CallQualityPreset {
  if (memory) return memory;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return CALL_QUALITY_PRESETS.find((preset) => preset === raw) ?? "auto";
  } catch {
    return "auto";
  }
}

export function writeCallQualityPreset(preset: CallQualityPreset): void {
  memory = preset;
  try {
    window.localStorage.setItem(STORAGE_KEY, preset);
  } catch {
    // Vale até fechar o app.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeCallQualityPreset(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Preferência por dispositivo do estilo "liquid glass", aplicada como `data-glass` em <html>.

import {
  createDevicePrefsStore,
  readBoolean,
} from "@/modules/settings/device-prefs-store";
import {
  GLASS_PHONE_MAX_SIDE,
  GLASS_STORAGE_KEY,
} from "@/modules/settings/glass-boot";

export interface GlassPrefs {
  enabled: boolean;
}

export const DEFAULT_GLASS_PREFS: GlassPrefs = { enabled: true };

export function normalizeGlassPrefs(raw: unknown): GlassPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_GLASS_PREFS };
  const record = raw as Record<string, unknown>;
  return { enabled: readBoolean(record.enabled, DEFAULT_GLASS_PREFS.enabled) };
}

export const glassPrefsStore = createDevicePrefsStore<GlassPrefs>({
  key: GLASS_STORAGE_KEY,
  defaults: DEFAULT_GLASS_PREFS,
  normalize: normalizeGlassPrefs,
});

/**
 * Celular (menor lado da tela < 600px e toque): o único lugar com vidro.
 * Mesma regra do script de boot em glass-boot.ts.
 */
export function isPhoneDevice(): boolean {
  if (typeof window === "undefined") return false;
  const smallestSide = Math.min(window.screen.width, window.screen.height);
  return smallestSide < GLASS_PHONE_MAX_SIDE && navigator.maxTouchPoints > 0;
}

export function applyGlassToDocument(
  prefs: GlassPrefs,
  root: HTMLElement = document.documentElement,
): void {
  if (prefs.enabled && isPhoneDevice()) root.setAttribute("data-glass", "on");
  else root.removeAttribute("data-glass");
}


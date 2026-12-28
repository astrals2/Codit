import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyGlassToDocument,
  DEFAULT_GLASS_PREFS,
  normalizeGlassPrefs,
} from "@/modules/settings/glass-settings";
import { GLASS_BOOT_SCRIPT, GLASS_STORAGE_KEY } from "@/modules/settings/glass-boot";

function fakeRoot() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (n: string, v: string) => attrs.set(n, v),
    removeAttribute: (n: string) => attrs.delete(n),
  };
}

type Device = "phone" | "tablet" | "desktop";

const SCREENS: Record<Device, { width: number; height: number; touch: number }> = {
  phone: { width: 390, height: 844, touch: 5 },
  // Tablet: menor lado de 768px, por isso fica sem vidro.
  tablet: { width: 768, height: 1024, touch: 5 },
  desktop: { width: 1366, height: 768, touch: 0 },
};

function stubDevice(device: Device) {
  const { width, height, touch } = SCREENS[device];
  vi.stubGlobal("window", { screen: { width, height } });
  vi.stubGlobal("screen", { width, height });
  vi.stubGlobal("navigator", { maxTouchPoints: touch });
}

function boot(stored: string | null, device: Device = "phone") {
  stubDevice(device);
  const root = fakeRoot();
  vi.stubGlobal("localStorage", { getItem: () => stored });
  vi.stubGlobal("document", { documentElement: root });
  new Function(GLASS_BOOT_SCRIPT)();
  return root;
}

afterEach(() => vi.unstubAllGlobals());

describe("liquid glass", () => {
  it("vem ligado por padrão e respeita desligar", () => {
    expect(normalizeGlassPrefs(null)).toEqual(DEFAULT_GLASS_PREFS);
    expect(DEFAULT_GLASS_PREFS.enabled).toBe(true);
    expect(normalizeGlassPrefs({ enabled: false }).enabled).toBe(false);
  });

  it("aplica e remove data-glass no <html> no celular", () => {
    stubDevice("phone");
    const root = fakeRoot();
    const el = root as unknown as HTMLElement;
    applyGlassToDocument({ enabled: true }, el);
    expect(root.attrs.get("data-glass")).toBe("on");
    applyGlassToDocument({ enabled: false }, el);
    expect(root.attrs.has("data-glass")).toBe(false);
  });

  it("nunca liga no tablet nem no computador, mesmo com a preferência ligada", () => {
    for (const device of ["tablet", "desktop"] as const) {
      stubDevice(device);
      const root = fakeRoot();
      applyGlassToDocument({ enabled: true }, root as unknown as HTMLElement);
      expect(root.attrs.has("data-glass"), device).toBe(false);
    }
  });

  it("o script de boot liga só no celular, respeita desligado e ignora lixo", () => {
    expect(GLASS_STORAGE_KEY).toBe("codit:glass-prefs:v1");
    expect(boot(null).attrs.get("data-glass")).toBe("on");
    expect(boot(JSON.stringify({ enabled: false })).attrs.has("data-glass")).toBe(false);
    expect(boot("{oops").attrs.get("data-glass")).toBe("on");
    expect(boot(null, "tablet").attrs.has("data-glass")).toBe(false);
    expect(boot(null, "desktop").attrs.has("data-glass")).toBe(false);
  });
});

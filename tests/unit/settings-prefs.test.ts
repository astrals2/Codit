import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ACCESSIBILITY_PREFS,
  normalizeAccessibilityPrefs,
} from "@/modules/settings/accessibility-settings";
import {
  clearLocalDeviceData,
  normalizePrivacyControls,
  isErrorTelemetryAllowed,
  recordErrorTelemetryDecision,
  privacyControlsStore,
} from "@/modules/settings/privacy-settings";
import {
  parseSettingsHash,
  SETTINGS_GROUPS,
} from "@/modules/settings/settings-catalog";
import {
  applyMicrophoneGain,
  buildMicrophoneConstraints,
  DEFAULT_VOICE_PREFS,
  normalizeVoicePrefs,
  voicePrefsStore,
} from "@/modules/settings/voice-settings";

function stubBrowserStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const localStorage = {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
  vi.stubGlobal("window", {
    localStorage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  });
  return data;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("voice prefs", () => {
  it("normalizes invalid input to defaults and clamps volumes", () => {
    expect(normalizeVoicePrefs(null)).toEqual(DEFAULT_VOICE_PREFS);
    const prefs = normalizeVoicePrefs({
      inputVolume: 900,
      outputVolume: -20,
      echoCancellation: "yes",
      inputDeviceId: 5,
    });
    expect(prefs.inputVolume).toBe(200);
    expect(prefs.outputVolume).toBe(0);
    expect(prefs.echoCancellation).toBe(true);
    expect(prefs.inputDeviceId).toBe("");
  });

  it("keeps the new choice in memory when the storage is full", () => {
    const data = stubBrowserStorage({
      [voicePrefsStore.key]: JSON.stringify({ inputDeviceId: "mic-1" }),
    });
    expect(voicePrefsStore.read().inputDeviceId).toBe("mic-1");
    window.localStorage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    voicePrefsStore.update({ inputDeviceId: "mic-2" });
    expect(voicePrefsStore.read().inputDeviceId).toBe("mic-2");
    expect(data.get(voicePrefsStore.key)).toContain("mic-1");
  });

  it("builds constraints with an ideal device only when one is chosen", () => {
    expect(buildMicrophoneConstraints(DEFAULT_VOICE_PREFS)).toEqual({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
    expect(
      buildMicrophoneConstraints({
        ...DEFAULT_VOICE_PREFS,
        noiseSuppression: false,
        inputDeviceId: "mic-2",
      }),
    ).toEqual({
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true,
      deviceId: { ideal: "mic-2" },
    });
  });

  it("returns the original stream when gain is 100% or Web Audio is missing", () => {
    const stream = {} as MediaStream;
    expect(applyMicrophoneGain(stream, 100)).toBe(stream);
    expect(applyMicrophoneGain(stream, 150)).toBe(stream);
  });

  it("persists and resets through the store", () => {
    const data = stubBrowserStorage();
    voicePrefsStore.update({ outputVolume: 150, joinMuted: true });
    expect(voicePrefsStore.read().outputVolume).toBe(150);
    expect(JSON.parse(data.get("codit:voice-prefs:v1") ?? "{}")).toMatchObject({
      outputVolume: 150,
      joinMuted: true,
    });
    voicePrefsStore.reset();
    expect(voicePrefsStore.read()).toEqual(DEFAULT_VOICE_PREFS);
    expect(data.has("codit:voice-prefs:v1")).toBe(false);
  });
});

describe("accessibility prefs", () => {
  it("accepts only known font scales", () => {
    expect(normalizeAccessibilityPrefs({ fontScale: 125 }).fontScale).toBe(125);
    expect(normalizeAccessibilityPrefs({ fontScale: 77 }).fontScale).toBe(100);
    expect(normalizeAccessibilityPrefs(undefined)).toEqual(
      DEFAULT_ACCESSIBILITY_PREFS,
    );
  });
});

describe("privacy controls", () => {
  beforeEach(() => {
    stubBrowserStorage();
  });

  it("keeps telemetry off until an explicit decision (PRIV-02)", () => {
    expect(normalizePrivacyControls({})).toEqual({
      errorTelemetry: false,
      errorTelemetryDecidedAt: null,
      errorTelemetryPolicyVersion: null,
      hideMessagePreview: false,
    });
    // Valor antigo salvo como ligado, mas sem decisão registrada, não vale como aceite.
    expect(normalizePrivacyControls({ errorTelemetry: true }).errorTelemetry).toBe(false);
    expect(privacyControlsStore.read().errorTelemetry).toBe(false);
    expect(isErrorTelemetryAllowed()).toBe(false);
  });

  it("records the telemetry decision with date and policy version", () => {
    recordErrorTelemetryDecision(true, "2026-12", new Date("2026-12-08T12:00:00Z"));
    expect(privacyControlsStore.read()).toMatchObject({
      errorTelemetry: true,
      errorTelemetryDecidedAt: "2026-12-08T12:00:00.000Z",
      errorTelemetryPolicyVersion: "2026-12",
    });
    expect(isErrorTelemetryAllowed()).toBe(true);
    recordErrorTelemetryDecision(false, "2026-12");
    expect(isErrorTelemetryAllowed()).toBe(false);
  });

  it("clears local prefs but preserves pending offline data and push tokens", () => {
    const data = stubBrowserStorage({
      "codit:appearance:v1": "{}",
      "codit:voice-prefs:v1": "{}",
      "codit:offline-lesson-attempts:v1": "[1]",
      "codit:android-push-token": "t",
      "codit:web-push-endpoint": "e",
      "sb-project-auth-token": "session",
    });
    expect(clearLocalDeviceData()).toBe(2);
    expect([...data.keys()].sort()).toEqual([
      "codit:android-push-token",
      "codit:offline-lesson-attempts:v1",
      "codit:web-push-endpoint",
      "sb-project-auth-token",
    ]);
  });
});

describe("settings catalog", () => {
  it("parses section hashes and falls back to profile", () => {
    expect(parseSettingsHash("#voice")).toBe("voice");
    expect(parseSettingsHash("#Accessibility")).toBe("accessibility");
    expect(parseSettingsHash("#nope")).toBe("profile");
    expect(parseSettingsHash("")).toBe("profile");
  });

  it("has unique section ids", () => {
    const ids = SETTINGS_GROUPS.flatMap((group) =>
      group.sections.map((section) => section.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

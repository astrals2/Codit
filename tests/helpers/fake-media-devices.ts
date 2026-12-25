// `navigator.mediaDevices` simulado com vários microfones, plugados e
// desplugados durante o teste, e a lista no formato do Chromium (entrada
// "default" espelhando o microfone padrão do sistema).

import { vi } from "vitest";
import {
  fakeAudioStream,
  fakeAudioTrack,
  type FakeAudioTrack,
} from "./fake-rtc";

export class FakeMediaDevices extends EventTarget {
  /** Aparelhos que só deixam um microfone aberto por vez (Android, Firefox). */
  exclusive = false;
  deniedIds = new Set<string>();
  /** Presos em outro aplicativo. */
  busyIds = new Set<string>();
  opened: string[] = [];
  /** Segura as próximas aberturas até `release()`. */
  private gate: Promise<void> | null = null;
  private openGate: () => void = () => {};
  private microphones: string[];
  private systemDefault: string;
  readonly tracks: FakeAudioTrack[] = [];

  constructor(microphones: string[]) {
    super();
    this.microphones = [...microphones];
    this.systemDefault = microphones[0] ?? "";
  }

  hold(): void {
    this.gate = new Promise((resolve) => {
      this.openGate = resolve;
    });
  }

  release(): void {
    this.gate = null;
    this.openGate();
  }

  live(): string[] {
    return this.tracks
      .filter((track) => track.readyState === "live")
      .map((track) => track.label);
  }

  plug(id: string, options: { asDefault?: boolean } = {}): void {
    this.microphones.push(id);
    if (options.asDefault || !this.systemDefault) {
      this.systemDefault = id;
    }
    this.dispatchEvent(new Event("devicechange"));
  }

  unplug(id: string): void {
    this.microphones = this.microphones.filter((entry) => entry !== id);
    if (this.systemDefault === id) {
      this.systemDefault = this.microphones[0] ?? "";
    }
    for (const track of this.tracks) {
      if (track.label === id && track.readyState === "live") {
        track.unplug();
      }
    }
    this.dispatchEvent(new Event("devicechange"));
  }

  setSystemDefault(id: string): void {
    this.systemDefault = id;
    this.dispatchEvent(new Event("devicechange"));
  }

  enumerateDevices = async () => {
    const describe = (deviceId: string, id: string) => ({
      kind: "audioinput",
      deviceId,
      groupId: `group-${id}`,
      label: deviceId === "default" ? `Padrão - ${id}` : id,
    });
    return [
      ...(this.systemDefault ? [describe("default", this.systemDefault)] : []),
      ...this.microphones.map((id) => describe(id, id)),
    ];
  };

  getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
    const audio = constraints.audio as MediaTrackConstraints;
    // Como o Chrome: `ideal` é ignorado, só `exact` escolhe o aparelho.
    const wanted = (audio?.deviceId as { exact?: string } | undefined)?.exact;
    await this.gate;
    if (wanted && !this.microphones.includes(wanted)) {
      throw new DOMException("missing", "OverconstrainedError");
    }
    const id = wanted ?? this.systemDefault;
    if (!id) {
      throw new DOMException("none", "NotFoundError");
    }
    if (this.deniedIds.has(id)) {
      throw new DOMException("denied", "NotAllowedError");
    }
    if (this.busyIds.has(id) || (this.exclusive && this.live().length > 0)) {
      throw new DOMException("busy", "NotReadableError");
    }
    const track = fakeAudioTrack(id, wanted === id ? id : "default");
    this.tracks.push(track);
    this.opened.push(id);
    return fakeAudioStream(track);
  });
}

/** `window` mínimo com `localStorage`, para as preferências de voz. */
export function createStorageWindow() {
  const values = new Map<string, string>();
  return Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
  });
}

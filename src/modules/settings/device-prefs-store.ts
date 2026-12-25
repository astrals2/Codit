// Armazenamento local reativo para preferências por dispositivo (voz, acessibilidade, privacidade).
// Cada preferência vive em `localStorage` e notifica a aba atual e as demais via evento.

import { useSyncExternalStore } from "react";

export interface DevicePrefsStore<T> {
  key: string;
  defaults: T;
  normalize: (raw: unknown) => T;
  read: () => T;
  write: (next: T) => T;
  update: (patch: Partial<T>) => T;
  reset: () => T;
  subscribe: (listener: () => void) => () => void;
  useValue: () => T;
}

export function createDevicePrefsStore<T extends object>(config: {
  key: string;
  defaults: T;
  normalize: (raw: unknown) => T;
}): DevicePrefsStore<T> {
  const { key, defaults, normalize } = config;
  const eventName = `${key}:changed`;
  const listeners = new Set<() => void>();
  let cachedRaw: string | null = null;
  let cachedValue: T = defaults;

  function read(): T {
    if (typeof window === "undefined" || !window.localStorage) {
      return defaults;
    }
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      return cachedValue;
    }
    if (raw === cachedRaw) {
      return cachedValue;
    }
    cachedRaw = raw;
    if (raw === null) {
      cachedValue = defaults;
      return cachedValue;
    }
    try {
      cachedValue = normalize(JSON.parse(raw));
    } catch {
      cachedValue = defaults;
    }
    return cachedValue;
  }

  function emit() {
    for (const listener of listeners) {
      listener();
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(eventName));
    }
  }

  function write(next: T): T {
    const normalized = normalize(next);
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        window.localStorage.setItem(key, JSON.stringify(normalized));
      } catch {
        // Armazenamento indisponível ou cheio: vale em memória nesta sessão. O
        // valor antigo ainda gravado não pode vencer o novo na próxima leitura.
        try {
          cachedRaw = window.localStorage.getItem(key);
        } catch {
          cachedRaw = null;
        }
        cachedValue = normalized;
      }
    }
    emit();
    return read();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        listener();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("storage", onStorage);
    }
    return () => {
      listeners.delete(listener);
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", onStorage);
      }
    };
  }

  return {
    key,
    defaults,
    normalize,
    read,
    write,
    update: (patch) => write({ ...read(), ...patch }),
    reset: () => {
      if (typeof window !== "undefined" && window.localStorage) {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // noop
        }
      }
      cachedRaw = null;
      cachedValue = defaults;
      emit();
      return defaults;
    },
    subscribe,
    useValue: () => useSyncExternalStore(subscribe, read, () => defaults),
  };
}

export function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

export function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function readDeviceId(value: unknown): string {
  return typeof value === "string" && value.length <= 256 ? value : "";
}

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adoptNewerNativeSession,
  consumeNativePendingCallAnswer,
} from "@/lib/codit-native-bridge";

const KEY = "codit-supabase-auth";
const USER = "11111111-1111-4111-8111-111111111111";
const STORED = {
  access_token: "acesso-antigo",
  refresh_token: "avo",
  expires_at: 1_000,
  expires_in: 3600,
  token_type: "bearer",
  user: { id: USER, email: "ana@example.com" },
};
const NATIVE = {
  userId: USER,
  accessToken: "acesso-novo",
  refreshToken: "neto",
  expiresAtSec: 8_200,
};

function openApp(
  stored: unknown,
  getAuthSession?: () => string,
): () => Record<string, unknown> | null {
  const store = new Map<string, string>();
  if (stored !== null) {
    store.set(
      KEY,
      typeof stored === "string" ? stored : JSON.stringify(stored),
    );
  }
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
    CoditNative: { getInsets: () => "", getAuthSession },
  });
  return () => {
    const raw = store.get(KEY);
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("sessão renovada pelo app enquanto a página estava fechada", () => {
  it("adota a sessão mais nova sem perder o resto do que estava salvo", () => {
    const read = openApp(STORED, () => JSON.stringify(NATIVE));
    adoptNewerNativeSession(KEY);
    expect(read()).toEqual({
      ...STORED,
      access_token: "acesso-novo",
      refresh_token: "neto",
      expires_at: 8_200,
    });
  });

  it.each([
    ["a do app é mais velha", STORED, { ...NATIVE, expiresAtSec: 900 }],
    ["a do app é a mesma", STORED, { ...NATIVE, expiresAtSec: 1_000 }],
    ["é de outra conta", STORED, { ...NATIVE, userId: "outra" }],
    ["falta o token de renovação", STORED, { ...NATIVE, refreshToken: "" }],
  ])("mantém a da página quando %s", (_caso, stored, native) => {
    const read = openApp(stored, () => JSON.stringify(native));
    adoptNewerNativeSession(KEY);
    expect(read()).toEqual(stored);
  });

  it("não ressuscita a sessão de quem saiu da conta", () => {
    const read = openApp(null, () => JSON.stringify(NATIVE));
    adoptNewerNativeSession(KEY);
    expect(read()).toBeNull();
  });

  it("não quebra com app antigo, resposta vazia ou dado corrompido", () => {
    openApp(STORED);
    expect(() => adoptNewerNativeSession(KEY)).not.toThrow();
    openApp(STORED, () => "");
    expect(() => adoptNewerNativeSession(KEY)).not.toThrow();
    openApp("{quebrado", () => JSON.stringify(NATIVE));
    expect(() => adoptNewerNativeSession(KEY)).not.toThrow();
    vi.stubGlobal("window", undefined);
    expect(() => adoptNewerNativeSession(KEY)).not.toThrow();
  });
});

describe("Atender tocado com o app fechado", () => {
  it("entrega a conversa guardada e nada quando não há", () => {
    vi.stubGlobal("window", {
      CoditNative: {
        getInsets: () => "",
        consumePendingCallAnswer: () => "c1",
      },
    });
    expect(consumeNativePendingCallAnswer()).toBe("c1");
    vi.stubGlobal("window", {
      CoditNative: { getInsets: () => "", consumePendingCallAnswer: () => "" },
    });
    expect(consumeNativePendingCallAnswer()).toBeNull();
    vi.stubGlobal("window", { CoditNative: { getInsets: () => "" } });
    expect(consumeNativePendingCallAnswer()).toBeNull();
  });
});

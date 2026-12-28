import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumePostAuthPath,
  POST_AUTH_PATH_TTL_MS,
  rememberPostAuthPath,
  toSafeInternalPath,
} from "@/modules/auth/post-auth-path";

function stubStorage(): Map<string, string> {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    },
  });
  return data;
}

describe("toSafeInternalPath", () => {
  it("mantém caminhos internos com busca e âncora", () => {
    expect(toSafeInternalPath("/trilhas/licao?slug=a#b")).toBe("/trilhas/licao?slug=a#b");
  });

  it.each([
    null,
    "",
    "trilhas",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
  ])("recusa %j", (raw) => {
    expect(toSafeInternalPath(raw)).toBeNull();
  });
});

describe("destino lembrado para o retorno do login externo", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("devolve uma vez só", () => {
    stubStorage();
    rememberPostAuthPath("/trilhas?aba=praticar", 1_000);
    expect(consumePostAuthPath(2_000)).toBe("/trilhas?aba=praticar");
    expect(consumePostAuthPath(2_000)).toBeNull();
  });

  it("vence depois do prazo", () => {
    stubStorage();
    rememberPostAuthPath("/demo", 0);
    expect(consumePostAuthPath(POST_AUTH_PATH_TTL_MS + 1)).toBeNull();
  });

  it("não guarda destino externo e apaga o anterior", () => {
    const data = stubStorage();
    rememberPostAuthPath("/demo", 0);
    rememberPostAuthPath("//evil.example", 0);
    expect(data.size).toBe(0);
  });

  it("ignora conteúdo adulterado no armazenamento", () => {
    const data = stubStorage();
    rememberPostAuthPath("/demo", 0);
    const key = [...data.keys()][0]!;
    data.set(key, JSON.stringify({ path: "//evil.example", savedAt: 0 }));
    expect(consumePostAuthPath(1)).toBeNull();
    data.set(key, "{");
    expect(consumePostAuthPath(1)).toBeNull();
  });
});

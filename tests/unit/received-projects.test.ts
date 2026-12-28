import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isReceivedProject, markProjectAsReceived } from "../../src/modules/sandbox/received-projects";
import { resolveProjectLanguage } from "../../src/modules/messaging/chat-code-project";

describe("projetos recebidos de outra pessoa", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lembra só dos marcados, sem repetir e com limite", () => {
    expect(isReceivedProject("a")).toBe(false);
    markProjectAsReceived("a");
    markProjectAsReceived("a");
    expect(isReceivedProject("a")).toBe(true);
    expect(isReceivedProject(null)).toBe(false);
    for (let i = 0; i < 250; i += 1) markProjectAsReceived(`p${i}`);
    expect(isReceivedProject("a")).toBe(false);
    expect(isReceivedProject("p249")).toBe(true);
  });

  it("não quebra com armazenamento corrompido ou bloqueado", () => {
    store.set("codit:received-projects:v1", "{");
    expect(isReceivedProject("a")).toBe(false);
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("bloqueado"); },
      setItem: () => { throw new Error("bloqueado"); },
    });
    expect(() => markProjectAsReceived("a")).not.toThrow();
    expect(isReceivedProject("a")).toBe(false);
  });

  it("só oferece projeto para linguagens que o estúdio conhece", () => {
    expect(resolveProjectLanguage("PY")).toBe("python");
    expect(resolveProjectLanguage("tsx")).toBe("react");
    expect(resolveProjectLanguage("text")).toBeNull();
    expect(resolveProjectLanguage(undefined)).toBeNull();
  });
});

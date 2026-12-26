import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAppToasts, getAppToastsSnapshot } from "@/lib/app-toast";
import { importWithRetry } from "@/lib/lazy-import";

function chunkError() {
  const error = new Error("Failed to load chunk /_next/static/chunks/x.js");
  error.name = "ChunkLoadError";
  return error;
}

describe("importWithRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    clearAppToasts();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("insiste quando a rede falha e entrega a parte assim que ela baixa", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(chunkError())
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValue("parte");
    const result = importWithRetry(load);
    await vi.advanceTimersByTimeAsync(4_000);
    await expect(result).resolves.toBe("parte");
    expect(load).toHaveBeenCalledTimes(3);
    expect(getAppToastsSnapshot()).toHaveLength(0);
  });

  it("tenta na hora em que a internet volta", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValue("parte");
    const result = importWithRetry(load);
    await vi.advanceTimersByTimeAsync(10);
    window.dispatchEvent(new Event("online"));
    await expect(result).resolves.toBe("parte");
  });

  it("avisa uma vez quando a falha persiste com internet", async () => {
    void importWithRetry(() => Promise.reject(chunkError()));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getAppToastsSnapshot().length).toBeLessThanOrEqual(1);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("não esconde um erro do próprio código", async () => {
    await expect(
      importWithRetry(() => Promise.reject(new TypeError("defeito"))),
    ).rejects.toThrow("defeito");
  });
});

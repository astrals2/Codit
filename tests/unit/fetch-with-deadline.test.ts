import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { fetchWithDeadline } from "@/lib/supabase/fetch-with-deadline";
import { mapSupabaseDatabaseError } from "@/lib/supabase/errors";

const REST = "https://x.supabase.co/rest/v1/tracks";

/** Servidor que aceita a conexão e nunca responde. */
function silentServer() {
  const mock = vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      }),
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}

describe("fetchWithDeadline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("leitura sem resposta vira erro de rede em 15 s, sem repetir a espera", async () => {
    const mock = silentServer();
    const client = createClient("https://x.supabase.co", "chave", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchWithDeadline },
    });
    const pending = client.from("tracks").select("id");
    let result: Awaited<typeof pending> | null = null;
    void pending.then((value) => (result = value));
    await vi.advanceTimersByTimeAsync(14_900);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(result!.error?.message).toMatch(/failed to fetch/i);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mapSupabaseDatabaseError(result!.error)).toMatch(/conexão/i);
  });

  it("gravação espera 30 s", async () => {
    silentServer();
    const failed = vi.fn();
    fetchWithDeadline(REST, { method: "POST" }).catch(failed);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_100);
    expect(failed).toHaveBeenCalledOnce();
  });

  it("não interrompe download que já começou nem mexe em arquivos e funções", async () => {
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal;
      return new Response("ok");
    });
    await fetchWithDeadline(REST);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(signal?.aborted).toBe(false);

    await fetchWithDeadline("https://x.supabase.co/functions/v1/lesson-ai-tutor", { method: "POST" });
    expect(signal).toBeUndefined();
  });

  it("respeita o cancelamento de quem chamou", async () => {
    silentServer();
    const caller = new AbortController();
    const pending = fetchWithDeadline(REST, { signal: caller.signal });
    const outcome = expect(pending).rejects.toBe("saiu da tela");
    caller.abort("saiu da tela");
    await outcome;
  });
});

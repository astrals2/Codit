import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O Phoenix lê `window` ao ser importado: o DOM mínimo precisa existir antes.
const dom = vi.hoisted(() => {
  const windowTarget = new EventTarget();
  const documentTarget = Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
  Object.assign(globalThis, { window: windowTarget, document: documentTarget });
  return { windowTarget, documentTarget };
});

import { keepRealtimeAlive } from "@/lib/supabase/realtime-keepalive";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

function setVisibility(state: DocumentVisibilityState) {
  dom.documentTarget.visibilityState = state;
  // No navegador o evento nasce no document e sobe até o window.
  dom.documentTarget.dispatchEvent(new Event("visibilitychange"));
  dom.windowTarget.dispatchEvent(new Event("visibilitychange"));
}

async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

describe("Realtime com a janela em segundo plano", () => {
  let stop: () => void = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    setVisibility("visible");
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  async function connectedClient() {
    const hub = new RealtimeHub();
    const client = createHubClient(hub, "ana");
    const statuses: string[] = [];
    client
      .channel("codit:user-inbox:ana", { config: { private: true } })
      .subscribe((status) => statuses.push(status));
    await wait(50);
    expect(statuses).toEqual(["SUBSCRIBED"]);
    return { hub, client, statuses };
  }

  it("sozinho, o cliente do Supabase não reconecta enquanto a janela está oculta", async () => {
    const { hub } = await connectedClient();
    setVisibility("hidden");
    hub.goOffline("ana");
    await wait(1_000);
    hub.goOnline("ana");
    await wait(120_000);
    expect(hub.isConnected("ana")).toBe(false);
  });

  it("reconecta e reentra nos canais sem esperar a janela voltar", async () => {
    const { hub, client, statuses } = await connectedClient();
    stop = keepRealtimeAlive(client);
    setVisibility("hidden");
    hub.goOffline("ana");
    await wait(1_000);
    hub.goOnline("ana");
    await wait(15_000);
    expect(hub.isConnected("ana")).toBe(true);
    expect(hub.members("codit:user-inbox:ana")).toEqual(["ana"]);
    expect(statuses.at(-1)).toBe("SUBSCRIBED");
  });

  it("não abre conexão quando ninguém usa o Realtime", async () => {
    const hub = new RealtimeHub();
    const client = createHubClient(hub, "ana");
    stop = keepRealtimeAlive(client);
    setVisibility("hidden");
    await wait(30_000);
    expect(hub.isConnected("ana")).toBe(false);
  });

  it("segura uma trava compartilhada para o navegador não congelar a aba", async () => {
    const request = vi.fn(
      (_name: string, _options: LockOptions, hold: () => Promise<void>) =>
        hold(),
    );
    vi.stubGlobal("navigator", { locks: { request } });
    const { client } = await connectedClient();
    const release = keepRealtimeAlive(client);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]?.[1]).toEqual({ mode: "shared" });

    let released = false;
    void request.mock.results[0]?.value.then(() => (released = true));
    await wait(60_000);
    expect(released).toBe(false);
    release();
    await wait(0);
    expect(released).toBe(true);
    vi.unstubAllGlobals();
  });

  it("confere a conexão assim que a rede volta", async () => {
    const { hub, client } = await connectedClient();
    stop = keepRealtimeAlive(client);
    setVisibility("hidden");
    hub.goOffline("ana");
    await wait(1_000);
    hub.goOnline("ana");
    dom.windowTarget.dispatchEvent(new Event("online"));
    await wait(200);
    expect(hub.isConnected("ana")).toBe(true);
  });
});

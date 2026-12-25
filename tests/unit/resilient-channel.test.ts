import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

const TOPIC = "codit:user-inbox:ana";

async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

describe("canal que se recupera", () => {
  let hub: RealtimeHub;

  beforeEach(() => {
    vi.useFakeTimers();
    hub = new RealtimeHub();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function open() {
    const client = createHubClient(hub, "ana");
    const received: unknown[] = [];
    const statuses: string[] = [];
    const onResume = vi.fn();
    const close = openResilientChannel(
      client,
      () =>
        client
          .channel(TOPIC, { config: { private: true } })
          .on("broadcast", { event: "call:incoming" }, (event) =>
            received.push(event.payload),
          ),
      { onStatus: (status) => statuses.push(status), onResume },
    );
    return { client, received, statuses, onResume, close };
  }

  async function broadcast(payload: Record<string, unknown>) {
    const sender = createHubClient(hub, "servidor").channel(TOPIC, {
      config: { private: true },
    });
    sender.subscribe();
    await wait(50);
    await sender.send({ type: "broadcast", event: "call:incoming", payload });
    await wait(50);
  }

  it("volta a receber eventos depois que o servidor encerra o canal", async () => {
    const { received, statuses } = open();
    await wait(50);
    hub.closeChannel("ana", TOPIC);
    await wait(50);
    expect(statuses).toEqual(["SUBSCRIBED", "CLOSED"]);
    await wait(2_000);
    expect(statuses.at(-1)).toBe("SUBSCRIBED");
    await broadcast({ callId: "1" });
    expect(received).toEqual([{ callId: "1" }]);
  });

  it("avisa só quando volta de uma queda", async () => {
    const { onResume } = open();
    await wait(5_000);
    expect(onResume).not.toHaveBeenCalled();
    hub.goOffline("ana");
    await wait(5_000);
    hub.goOnline("ana");
    await wait(20_000);
    expect(onResume).toHaveBeenCalledTimes(1);
    hub.closeChannel("ana", TOPIC);
    await wait(5_000);
    expect(onResume).toHaveBeenCalledTimes(2);
  });

  it("não reabre depois de fechado por quem abriu", async () => {
    const { client, statuses, close } = open();
    await wait(50);
    close();
    await wait(60_000);
    expect(statuses).toEqual(["SUBSCRIBED"]);
    expect(client.getChannels()).toHaveLength(0);
    expect(hub.members(TOPIC)).toEqual([]);
  });

  it("libera o tópico na hora, mesmo durante a espera para reabrir", async () => {
    const { client, close } = open();
    await wait(50);
    hub.closeChannel("ana", TOPIC);
    await wait(50);
    close();
    const next = client.channel(TOPIC, { config: { private: true } });
    next.subscribe();
    await wait(30_000);
    expect(client.getChannels()).toEqual([next]);
    expect(hub.members(TOPIC)).toEqual(["ana"]);
  });
});

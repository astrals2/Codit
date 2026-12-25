import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCallRoomObserver,
  describeCallRoom,
  type CallRoomObserver,
} from "@/modules/messaging/voice-call/call-room-observer";
import { createCallRealtimeChannel } from "@/modules/messaging/voice-call/voice-call-signaling";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

const GROUP = "aaaaaaaa-0000-4000-8000-00000000000a";
const TOPIC = `codit:call:${GROUP}`;
const ANA = "11111111-1111-4111-8111-111111111111";
const BIA = "22222222-2222-4222-8222-222222222222";
const ME = "99999999-9999-4999-8999-999999999999";

async function wait(ms = 50) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

describe("quem já está na chamada do grupo", () => {
  let hub: RealtimeHub;
  let client: CoditSupabaseClient;
  let observer: CallRoomObserver;

  beforeEach(() => {
    vi.useFakeTimers();
    hub = new RealtimeHub();
    client = createHubClient(hub, "eu");
    observer = createCallRoomObserver(() => client);
    observer.setViewer(ME);
  });

  afterEach(() => {
    observer.setViewer(null);
    vi.useRealTimers();
  });

  async function enterCall(userId: string, joinedAt = "2026-12-25T10:00:00Z") {
    const peer = createHubClient(hub, userId);
    const channel = createCallRealtimeChannel(peer, GROUP, userId);
    channel.subscribe();
    await wait();
    void channel.track({
      userId,
      username: userId === ANA ? "ana" : "bia",
      fullName: userId === ANA ? "Ana" : "Bia",
      avatarUrl: null,
      sessionId: `sessao-${userId}`,
      muted: false,
      deafened: false,
      cameraEnabled: false,
      screenSharing: false,
      joinedAt,
    });
    await wait();
    return () => {
      void peer.removeChannel(channel);
    };
  }

  const ids = () =>
    observer.getRoom(GROUP).participants.map((entry) => entry.userId);

  it("mostra quem já estava na chamada antes de a pessoa abrir o app", async () => {
    await enterCall(ANA);
    await enterCall(BIA);
    observer.watch(GROUP);
    await wait();
    expect(ids()).toEqual([ANA, BIA]);
    expect(observer.getRoom(GROUP).known).toBe(true);
  });

  it("acompanha quem entra e sai, e avisa a interface", async () => {
    const changes = vi.fn();
    observer.subscribe(changes);
    observer.watch(GROUP);
    await wait();
    expect(ids()).toEqual([]);
    const leave = await enterCall(ANA);
    expect(ids()).toEqual([ANA]);
    leave();
    await wait();
    expect(ids()).toEqual([]);
    expect(changes).toHaveBeenCalled();
  });

  it("só observa: ninguém vê quem apenas olha a lista", async () => {
    observer.watch(GROUP);
    await enterCall(ANA);
    const other = createCallRoomObserver(() => createHubClient(hub, "outro"));
    other.setViewer(BIA);
    other.watch(GROUP);
    await wait();
    expect(other.getRoom(GROUP).participants.map((p) => p.userId)).toEqual([
      ANA,
    ]);
    expect(hub.joins.every((entry) => entry.private)).toBe(true);
    other.setViewer(null);
  });

  it("mantém um canal só por conversa e fecha quando ninguém mais olha", async () => {
    const first = observer.watch(GROUP);
    const second = observer.watch(GROUP);
    await wait();
    expect(hub.members(TOPIC)).toEqual(["eu"]);
    first();
    await wait(10_000);
    expect(hub.members(TOPIC)).toEqual(["eu"]);
    second();
    await wait(10_000);
    expect(hub.members(TOPIC)).toEqual([]);
  });

  it("não reabre os canais quando a lista só muda de ordem", async () => {
    const release = observer.watch(GROUP);
    await wait();
    release();
    observer.watch(GROUP);
    await wait(10_000);
    expect(hub.joins.filter((entry) => entry.topic === TOPIC)).toHaveLength(1);
    expect(hub.members(TOPIC)).toEqual(["eu"]);
  });

  it("libera o tópico para a própria chamada e volta depois", async () => {
    await enterCall(ANA);
    observer.watch(GROUP);
    await wait();
    const resume = observer.suspend(GROUP);
    const channel = createCallRealtimeChannel(client, GROUP, ME);
    // Lança se o tópico ainda pertencer ao canal observador.
    channel.on("presence", { event: "sync" }, () => undefined);
    channel.subscribe();
    await wait();
    expect(ids()).toEqual([]);
    void client.removeChannel(channel);
    resume();
    await wait();
    expect(ids()).toEqual([ANA]);
  });

  it("não abre canal enquanto a própria chamada usa o tópico", async () => {
    const resume = observer.suspend(GROUP);
    observer.watch(GROUP);
    await wait();
    expect(hub.members(TOPIC)).toEqual([]);
    resume();
    await wait();
    expect(hub.members(TOPIC)).toEqual(["eu"]);
  });

  it("some da lista quem saiu durante uma queda de rede do observador", async () => {
    const leave = await enterCall(ANA);
    observer.watch(GROUP);
    await wait();
    hub.goOffline("eu");
    leave();
    await wait(5_000);
    hub.goOnline("eu");
    await wait(20_000);
    expect(ids()).toEqual([]);
  });

  it("recusa pela notificação mesmo sem a conversa estar sendo observada", async () => {
    const declines: unknown[] = [];
    const caller = createHubClient(hub, ANA);
    const channel = createCallRealtimeChannel(caller, GROUP, ANA);
    channel.on("broadcast", { event: "call:declined" }, (event) =>
      declines.push(event.payload),
    );
    channel.subscribe();
    await wait();

    const sent = observer.decline(GROUP, null);
    await wait();
    await sent;
    expect(declines).toEqual([{ userId: ME, callId: null }]);
    await wait(10_000);
    expect(hub.members(TOPIC)).not.toContain("eu");
  });

  it("troca de conta apaga o que a anterior via", async () => {
    await enterCall(ANA);
    observer.watch(GROUP);
    await wait();
    observer.setViewer(BIA);
    expect(ids()).toEqual([]);
    await wait();
    expect(ids()).toEqual([ANA]);
  });

  it("avisa a sala que a pessoa recusou", async () => {
    const caller = createHubClient(hub, ANA);
    const declined = vi.fn();
    createCallRealtimeChannel(caller, GROUP, ANA)
      .on("broadcast", { event: "call:declined" }, (event) =>
        declined(event.payload),
      )
      .subscribe();
    observer.watch(GROUP);
    await wait();
    await observer.decline(GROUP, "chamada-1");
    await wait();
    expect(declined).toHaveBeenCalledWith({ userId: ME, callId: "chamada-1" });
  });

  it("repassa a recusa feita em outro aparelho da mesma conta", async () => {
    const onDeclined = vi.fn();
    observer.watch(GROUP);
    observer.onDeclined(onDeclined);
    await wait();
    const phone = createHubClient(hub, "celular");
    const channel = createCallRealtimeChannel(phone, GROUP, ME);
    channel.subscribe();
    await wait();
    void channel.send({
      type: "broadcast",
      event: "call:declined",
      payload: { userId: ME, callId: "chamada-1" },
    });
    await wait();
    expect(onDeclined).toHaveBeenCalledWith(GROUP, {
      userId: ME,
      callId: "chamada-1",
    });
  });
});

describe("texto da chamada em andamento", () => {
  it("resume quem está na chamada", () => {
    expect(describeCallRoom(["Ana"])).toBe("Ana está em chamada");
    expect(describeCallRoom(["Ana", "Bia"])).toBe("Ana e Bia estão em chamada");
    expect(describeCallRoom(["Ana", "Bia", "Caio"])).toBe(
      "Ana, Bia e mais 1 estão em chamada",
    );
    expect(describeCallRoom(["Ana", "Bia", "Caio", "Davi"])).toBe(
      "Ana, Bia e mais 2 estão em chamada",
    );
  });
});

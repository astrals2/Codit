import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCallRoomObserver,
  type CallRoomObserver,
} from "@/modules/messaging/voice-call/call-room-observer";
import { watchRingingCall } from "@/modules/messaging/voice-call/ringing-watch";
import { createCallRealtimeChannel } from "@/modules/messaging/voice-call/voice-call-signaling";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

const CONVERSATION = "aaaaaaaa-0000-4000-8000-00000000000a";
const CALLER = "11111111-1111-4111-8111-111111111111";
const ME = "99999999-9999-4999-8999-999999999999";

async function wait(ms = 50) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

describe("chamada tocando neste aparelho", () => {
  let hub: RealtimeHub;
  let rooms: CallRoomObserver;
  const onEnded = vi.fn();
  let stop: () => void;

  beforeEach(async () => {
    vi.useFakeTimers();
    onEnded.mockReset();
    hub = new RealtimeHub();
    const client = createHubClient(hub, "computador");
    rooms = createCallRoomObserver(() => client);
    rooms.setViewer(ME);
    stop = watchRingingCall({
      rooms,
      conversationId: CONVERSATION,
      userId: ME,
      onEnded,
    });
    await wait();
  });

  afterEach(() => {
    stop();
    rooms.setViewer(null);
    vi.useRealTimers();
  });

  async function enter(userId: string, device: string) {
    const client = createHubClient(hub, device);
    const channel = createCallRealtimeChannel(client, CONVERSATION, userId);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void channel.track({
          userId,
          sessionId: device,
          joinedAt: "2026-12-25",
        });
      }
    });
    await wait();
    return { channel, leave: () => void client.removeChannel(channel) };
  }

  it("segue tocando enquanto quem ligou espera", async () => {
    await wait(10_000);
    await enter(CALLER, "celular-ana");
    await wait(20_000);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("para quando a pessoa atende em outro aparelho", async () => {
    await enter(CALLER, "celular-ana");
    await enter(ME, "meu-celular");
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("para quando a pessoa recusa em outro aparelho", async () => {
    const phone = await enter(CALLER, "celular-ana");
    void phone.channel.send({
      type: "broadcast",
      event: "call:declined",
      payload: { userId: CALLER, callId: null },
    });
    await wait();
    expect(onEnded).not.toHaveBeenCalled();
    void phone.channel.send({
      type: "broadcast",
      event: "call:declined",
      payload: { userId: ME, callId: null },
    });
    await wait();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("para quando quem ligou desiste, tolerando uma oscilação de rede", async () => {
    const caller = await enter(CALLER, "celular-ana");
    hub.goOffline("celular-ana");
    await wait(2_000);
    hub.goOnline("celular-ana");
    await wait(3_000);
    expect(onEnded).not.toHaveBeenCalled();
    caller.leave();
    await wait(6_000);
    expect(onEnded).toHaveBeenCalledTimes(1);
  });
});

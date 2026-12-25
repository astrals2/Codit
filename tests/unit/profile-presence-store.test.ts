import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

const fake = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("@/lib/supabase/client", () => ({
  getSupabaseClient: () => fake.client,
}));
vi.mock("react", () => ({
  useCallback: (callback: unknown) => callback,
  useSyncExternalStore: (subscribe: (listener: () => void) => unknown) => {
    subscribe(() => undefined);
    return null;
  },
}));

import {
  setPresenceViewer,
  usePresence,
} from "@/modules/profiles/presence-store";

const TOPIC = "codit:presence:viewer";

async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

describe("presence-store", () => {
  let hub: RealtimeHub;
  const fetched = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetched.mockReset();
    hub = new RealtimeHub();
    fake.client = createHubClient(hub, "viewer", {
      from: () => ({
        select: () => ({
          in: async (_column: string, ids: string[]) => {
            fetched(ids);
            return { data: [], error: null };
          },
        }),
      }),
    });
  });

  afterEach(async () => {
    setPresenceViewer(null);
    await wait(1_000);
    vi.useRealTimers();
  });

  it("recria o canal privado quando a lista de usuários observados cresce", async () => {
    setPresenceViewer("viewer");
    usePresence("alice");
    await wait(600);
    usePresence("bruno");
    await wait(600);

    expect(hub.joins).toEqual([
      {
        clientId: "viewer",
        topic: TOPIC,
        private: true,
        filters: ["user_id=in.(alice)"],
      },
      {
        clientId: "viewer",
        topic: TOPIC,
        private: true,
        filters: ["user_id=in.(alice,bruno)"],
      },
    ]);
    expect(hub.members(TOPIC)).toEqual(["viewer"]);
  });

  it("busca de novo o que perdeu quando a conexão volta", async () => {
    setPresenceViewer("viewer");
    usePresence("alice");
    await wait(600);
    fetched.mockReset();
    hub.goOffline("viewer");
    await wait(3_000);
    hub.goOnline("viewer");
    await wait(15_000);
    expect(hub.members(TOPIC)).toEqual(["viewer"]);
    expect(fetched).toHaveBeenCalledWith(expect.arrayContaining(["alice"]));
  });
});

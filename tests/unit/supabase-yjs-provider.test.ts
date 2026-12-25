import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  buildCollabChannelTopic,
  INITIAL_SYNC_WAIT_MS,
  MAX_COLLAB_DOC_LENGTH,
  OUTBOUND_UPDATE_COALESCE_MS,
} from "@/modules/sandbox/collab/collab-schemas";
import {
  decodeBase64ToUint8,
  encodeUint8ToBase64,
  SupabaseYjsProvider,
} from "@/modules/sandbox/collab/supabase-yjs-provider";

type BroadcastListener = (msg: { event: string; payload: unknown }) => void;
type PresenceListener = () => void;

class MockRealtimeBus {
  private channels = new Set<MockRealtimeChannel>();

  register(channel: MockRealtimeChannel): void {
    this.channels.add(channel);
  }

  unregister(channel: MockRealtimeChannel): void {
    this.channels.delete(channel);
  }

  broadcast(
    from: MockRealtimeChannel,
    event: string,
    payload: unknown,
  ): void {
    for (const ch of this.channels) {
      if (ch === from || ch.topic !== from.topic || !ch.connected) {
        continue;
      }
      ch.deliverBroadcast(event, payload);
    }
  }

  presenceState(topic: string): Record<string, unknown[]> {
    const state: Record<string, unknown[]> = {};
    for (const ch of this.channels) {
      if (ch.topic === topic && ch.connected && ch.trackedMeta) {
        state[ch.presenceKey] = [ch.trackedMeta];
      }
    }
    return state;
  }

  notifyPresence(topic: string): void {
    for (const ch of this.channels) {
      if (ch.topic === topic && ch.connected) {
        ch.deliverPresence();
      }
    }
  }
}

class MockRealtimeChannel {
  public connected = false;
  public trackedMeta: unknown = null;
  public readonly presenceKey: string;
  private readonly broadcastListeners = new Map<string, BroadcastListener[]>();
  private readonly presenceListeners: PresenceListener[] = [];
  private subscribeCallback: ((status: string) => void) | null = null;

  constructor(
    private readonly bus: MockRealtimeBus,
    public readonly topic: string,
    public readonly options: { config?: { private?: boolean; presence?: { key?: string } } },
  ) {
    this.presenceKey = options.config?.presence?.key ?? "anon";
    this.bus.register(this);
  }

  on(
    type: "broadcast" | "presence",
    filter: { event: string },
    callback: BroadcastListener | PresenceListener,
  ): this {
    if (type === "broadcast") {
      const list = this.broadcastListeners.get(filter.event) ?? [];
      list.push(callback as BroadcastListener);
      this.broadcastListeners.set(filter.event, list);
    } else {
      this.presenceListeners.push(callback as PresenceListener);
    }
    return this;
  }

  subscribe(callback: (status: string) => void): this {
    this.subscribeCallback = callback;
    this.connected = true;
    callback("SUBSCRIBED");
    return this;
  }

  /** Queda de rede: o realtime-js reentra sozinho no mesmo canal. */
  simulateDisconnect(): void {
    this.connected = false;
    this.subscribeCallback?.("CHANNEL_ERROR");
  }

  /** Encerrado pelo servidor: este canal não volta mais. */
  simulateServerClose(): void {
    this.connected = false;
    this.subscribeCallback?.("CLOSED");
  }

  simulateReconnect(): void {
    this.connected = true;
    this.subscribeCallback?.("SUBSCRIBED");
  }

  async track(meta: unknown): Promise<"ok"> {
    this.trackedMeta = meta;
    this.bus.notifyPresence(this.topic);
    return "ok";
  }

  presenceState(): Record<string, unknown[]> {
    return this.bus.presenceState(this.topic);
  }

  async send(msg: {
    type: "broadcast";
    event: string;
    payload: unknown;
  }): Promise<"ok"> {
    if (this.connected) {
      this.bus.broadcast(this, msg.event, msg.payload);
    }
    return "ok";
  }

  deliverBroadcast(event: string, payload: unknown): void {
    const list = this.broadcastListeners.get(event) ?? [];
    for (const listener of list) {
      listener({ event, payload });
    }
  }

  deliverPresence(): void {
    for (const listener of this.presenceListeners) {
      listener();
    }
  }

  async unsubscribe(): Promise<"ok"> {
    this.connected = false;
    this.trackedMeta = null;
    this.bus.unregister(this);
    this.bus.notifyPresence(this.topic);
    return "ok";
  }
}

function makeMockClient(
  bus: MockRealtimeBus,
  createdChannels: MockRealtimeChannel[],
): CoditSupabaseClient {
  return {
    channel: (
      topic: string,
      options?: { config?: { private?: boolean; presence?: { key?: string } } },
    ) => {
      const ch = new MockRealtimeChannel(bus, topic, options ?? {});
      createdChannels.push(ch);
      return ch;
    },
    removeChannel: vi.fn().mockResolvedValue("ok"),
  } as unknown as CoditSupabaseClient;
}

describe("SupabaseYjsProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("codifica e decodifica Base64 preservando bytes", () => {
    const raw = new Uint8Array([0, 1, 42, 128, 254, 255]);
    const encoded = encodeUint8ToBase64(raw);
    const decoded = decodeBase64ToUint8(encoded);
    expect(decoded).toEqual(raw);
  });

  it("sincroniza edições concorrentes de duas contas sem perda de texto e usa canal privado", () => {
    const bus = new MockRealtimeBus();
    const channelsA: MockRealtimeChannel[] = [];
    const channelsB: MockRealtimeChannel[] = [];
    const projectId = "11111111-1111-4111-8111-111111111111";

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const awarenessA = new Awareness(docA);
    const awarenessB = new Awareness(docB);

    const providerA = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsA),
      projectId,
      doc: docA,
      awareness: awarenessA,
      fileKeys: ["file:index.html", "file:script.js"],
      localPeer: {
        userId: "user-a",
        username: "alice",
        displayName: "Alice",
        color: "#F59E0B",
        activeTab: "index.html",
        isOwner: true,
      },
      initialSeedValues: {
        "file:index.html": "<h1>Codit</h1>",
        "file:script.js": "console.log(1);",
      },
    });

    providerA.connect();
    expect(channelsA[0]?.topic).toBe(buildCollabChannelTopic(projectId));
    expect(channelsA[0]?.options.config?.private).toBe(true);

    // Seed inicial do dono após janela de sync
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);
    expect(docA.getText("file:index.html").toString()).toBe("<h1>Codit</h1>");

    const providerB = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsB),
      projectId,
      doc: docB,
      awareness: awarenessB,
      fileKeys: ["file:index.html", "file:script.js"],
      localPeer: {
        userId: "user-b",
        username: "bruno",
        displayName: "Bruno",
        color: "#10B981",
        activeTab: "index.html",
        isOwner: false,
      },
      initialSeedValues: {
        "file:index.html": "<h1>Codit</h1>",
        "file:script.js": "console.log(1);",
      },
    });

    providerB.connect();
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);
    expect(docB.getText("file:index.html").toString()).toBe("<h1>Codit</h1>");

    // Edições simultâneas em posições diferentes
    docA.getText("file:index.html").insert(0, "<!-- A -->\n");
    docB.getText("file:index.html").insert(
      docB.getText("file:index.html").length,
      "\n<p>B</p>",
    );
    docB.getText("file:script.js").insert(
      docB.getText("file:script.js").length,
      "\nconsole.log(2);",
    );

    vi.advanceTimersByTime(OUTBOUND_UPDATE_COALESCE_MS + 20);

    expect(docA.getText("file:index.html").toString()).toBe(
      docB.getText("file:index.html").toString(),
    );
    expect(docA.getText("file:index.html").toString()).toContain("<!-- A -->");
    expect(docA.getText("file:index.html").toString()).toContain("<p>B</p>");
    expect(docA.getText("file:script.js").toString()).toBe(
      "console.log(1);\nconsole.log(2);",
    );

    providerA.destroy();
    providerB.destroy();
  });

  it("reconcilia edições offline após queda de rede e reconexão sem duplicar texto", () => {
    const bus = new MockRealtimeBus();
    const channelsA: MockRealtimeChannel[] = [];
    const channelsB: MockRealtimeChannel[] = [];
    const projectId = "22222222-2222-4222-8222-222222222222";

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const providerA = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsA),
      projectId,
      doc: docA,
      awareness: new Awareness(docA),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-a",
        username: "alice",
        displayName: "Alice",
        color: "#F59E0B",
        activeTab: "main.py",
        isOwner: true,
      },
      initialSeedValues: { "file:main": "print('oi')\n" },
    });

    providerA.connect();
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);

    const statusesB: string[] = [];
    const providerB = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsB),
      projectId,
      doc: docB,
      awareness: new Awareness(docB),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-b",
        username: "bruno",
        displayName: "Bruno",
        color: "#10B981",
        activeTab: "main.py",
        isOwner: false,
      },
      onStatusChange: (status) => statusesB.push(status),
    });

    providerB.connect();
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);

    // Simula queda de rede do peer B
    channelsB[0]!.simulateDisconnect();
    expect(statusesB).toContain("reconnecting");

    // Ambos editam enquanto B está desconectado
    docA.getText("file:main").insert(docA.getText("file:main").length, "a = 1\n");
    docB.getText("file:main").insert(docB.getText("file:main").length, "b = 2\n");
    vi.advanceTimersByTime(OUTBOUND_UPDATE_COALESCE_MS + 20);

    // Peer B reconecta
    channelsB[0]!.simulateReconnect();
    vi.advanceTimersByTime(OUTBOUND_UPDATE_COALESCE_MS + 50);

    expect(docA.getText("file:main").toString()).toBe(
      docB.getText("file:main").toString(),
    );
    expect(docA.getText("file:main").toString()).toContain("print('oi')");
    expect(docA.getText("file:main").toString()).toContain("a = 1");
    expect(docA.getText("file:main").toString()).toContain("b = 2");

    providerA.destroy();
    providerB.destroy();
  });

  it("reabre o canal encerrado pelo servidor e reconcilia as edições", () => {
    const bus = new MockRealtimeBus();
    const channelsA: MockRealtimeChannel[] = [];
    const channelsB: MockRealtimeChannel[] = [];
    const projectId = "22222222-2222-4222-8222-222222222222";

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const providerA = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsA),
      projectId,
      doc: docA,
      awareness: new Awareness(docA),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-a",
        username: "alice",
        displayName: "Alice",
        color: "#F59E0B",
        activeTab: "main.py",
        isOwner: true,
      },
      initialSeedValues: { "file:main": "print('oi')\n" },
    });

    providerA.connect();
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);

    const statusesB: string[] = [];
    const providerB = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsB),
      projectId,
      doc: docB,
      awareness: new Awareness(docB),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-b",
        username: "bruno",
        displayName: "Bruno",
        color: "#10B981",
        activeTab: "main.py",
        isOwner: false,
      },
      onStatusChange: (status) => statusesB.push(status),
    });

    providerB.connect();
    vi.advanceTimersByTime(INITIAL_SYNC_WAIT_MS + 10);

    channelsB[0]!.simulateServerClose();
    expect(statusesB).toContain("reconnecting");

    // Ambos editam enquanto B está desconectado
    docA.getText("file:main").insert(docA.getText("file:main").length, "a = 1\n");
    docB.getText("file:main").insert(docB.getText("file:main").length, "b = 2\n");
    vi.advanceTimersByTime(OUTBOUND_UPDATE_COALESCE_MS + 20);

    vi.advanceTimersByTime(1_000);
    expect(channelsB).toHaveLength(2);
    vi.advanceTimersByTime(OUTBOUND_UPDATE_COALESCE_MS + 50);

    expect(docA.getText("file:main").toString()).toBe(
      docB.getText("file:main").toString(),
    );
    expect(docA.getText("file:main").toString()).toContain("print('oi')");
    expect(docA.getText("file:main").toString()).toContain("a = 1");
    expect(docA.getText("file:main").toString()).toContain("b = 2");

    providerA.destroy();
    providerB.destroy();
  });

  it("emite aviso de limite quando documento ultrapassa 200k caracteres e encerra ao receber collab:revoked", () => {
    const bus = new MockRealtimeBus();
    const channelsA: MockRealtimeChannel[] = [];
    const channelsB: MockRealtimeChannel[] = [];
    const projectId = "33333333-3333-4333-8333-333333333333";

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const warnings: string[] = [];
    const onRevoked = vi.fn();

    const providerA = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsA),
      projectId,
      doc: docA,
      awareness: new Awareness(docA),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-a",
        username: "alice",
        displayName: "Alice",
        color: "#F59E0B",
        activeTab: "main.js",
        isOwner: true,
      },
      onLimitWarning: (msg) => warnings.push(msg),
    });

    const providerB = new SupabaseYjsProvider({
      client: makeMockClient(bus, channelsB),
      projectId,
      doc: docB,
      awareness: new Awareness(docB),
      fileKeys: ["file:main"],
      localPeer: {
        userId: "user-b",
        username: "bruno",
        displayName: "Bruno",
        color: "#10B981",
        activeTab: "main.js",
        isOwner: false,
      },
      onRevoked,
    });

    providerA.connect();
    providerB.connect();

    // Excede 200k caracteres
    docA.getText("file:main").insert(0, "x".repeat(MAX_COLLAB_DOC_LENGTH + 5));
    expect(warnings.length).toBeGreaterThan(0);

    // Dono revoga peer B
    providerA.broadcastCollaboratorRevoked("user-b");
    expect(onRevoked).toHaveBeenCalledTimes(1);
    expect(providerB.getStatus()).toBe("revoked");

    providerA.destroy();
    providerB.destroy();
  });
});

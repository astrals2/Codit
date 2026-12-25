// Servidor Realtime em memória (protocolo Phoenix, JSON 1.0.0) para testar com o
// cliente real do Supabase: presence, broadcast, queda de rede e canal encerrado
// pelo servidor.

import { RealtimeClient } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";

interface WireMessage {
  topic: string;
  event: string;
  payload: Record<string, unknown>;
  ref: string | null;
  join_ref?: string | null;
}

interface JoinConfig {
  broadcast?: { ack?: boolean; self?: boolean };
  presence?: { key?: string; enabled?: boolean };
  private?: boolean;
  postgres_changes?: Array<Record<string, unknown>>;
}

interface Member {
  socket: HubSocket;
  joinRef: string | null;
  config: JoinConfig;
  meta: Record<string, unknown> | null;
}

export interface HubSocket {
  clientId: string;
  deliver: (message: WireMessage) => void;
  drop: () => void;
}

const TOPIC_PREFIX = "realtime:";

export class RealtimeHub {
  private readonly topics = new Map<string, Member[]>();
  private readonly sockets = new Set<HubSocket>();
  private readonly offline = new Set<string>();
  private refCounter = 0;
  /** Todo canal aberto, para conferir que `private: true` nunca falta. */
  readonly joins: Array<{
    clientId: string;
    topic: string;
    private: boolean;
    filters: unknown[];
  }> = [];

  isOffline(clientId: string): boolean {
    return this.offline.has(clientId);
  }

  isConnected(clientId: string): boolean {
    return [...this.sockets].some((socket) => socket.clientId === clientId);
  }

  register(socket: HubSocket): void {
    this.sockets.add(socket);
  }

  unregister(socket: HubSocket): void {
    this.sockets.delete(socket);
    for (const topic of [...this.topics.keys()]) {
      this.removeMember(topic, socket);
    }
  }

  /** Derruba a conexão, como uma troca de rede. */
  goOffline(clientId: string): void {
    this.offline.add(clientId);
    for (const socket of [...this.sockets]) {
      if (socket.clientId === clientId) {
        this.unregister(socket);
        socket.drop();
      }
    }
  }

  goOnline(clientId: string): void {
    this.offline.delete(clientId);
  }

  /** O servidor encerra o canal (token vencido): o cliente não reassina sozinho. */
  closeChannel(clientId: string, topic: string): void {
    const fullTopic = `${TOPIC_PREFIX}${topic}`;
    for (const member of this.topics.get(fullTopic) ?? []) {
      if (member.socket.clientId === clientId) {
        this.removeMember(fullTopic, member.socket);
        member.socket.deliver({
          topic: fullTopic,
          event: "phx_close",
          payload: {},
          ref: member.joinRef,
          join_ref: member.joinRef,
        });
      }
    }
  }

  members(topic: string): string[] {
    return (this.topics.get(`${TOPIC_PREFIX}${topic}`) ?? []).map(
      (member) => member.socket.clientId,
    );
  }

  receive(socket: HubSocket, message: WireMessage): void {
    const { topic, event, payload, ref } = message;
    if (event === "heartbeat") {
      this.reply(socket, message, {});
      return;
    }
    if (event === "phx_join") {
      this.join(socket, message);
      return;
    }
    if (event === "phx_leave") {
      this.removeMember(topic, socket);
      this.reply(socket, message, {});
      return;
    }
    const member = this.topics
      .get(topic)
      ?.find((entry) => entry.socket === socket);
    if (!member) {
      return;
    }
    if (event === "broadcast") {
      for (const target of this.topics.get(topic) ?? []) {
        if (target !== member || member.config.broadcast?.self) {
          target.socket.deliver({ topic, event, payload, ref: null });
        }
      }
      if (member.config.broadcast?.ack) {
        this.reply(socket, message, {});
      }
      return;
    }
    if (event === "presence") {
      const previous = member.meta;
      const next =
        payload.event === "track"
          ? {
              ...(payload.payload as Record<string, unknown>),
              phx_ref: this.nextRef(),
            }
          : null;
      member.meta = next;
      this.sendPresenceDiff(topic, member, next, previous);
      if (ref) {
        this.reply(socket, message, {});
      }
    }
  }

  private nextRef(): string {
    this.refCounter += 1;
    return `ref-${this.refCounter}`;
  }

  private reply(
    socket: HubSocket,
    message: WireMessage,
    response: Record<string, unknown>,
  ): void {
    socket.deliver({
      topic: message.topic,
      event: "phx_reply",
      payload: { status: "ok", response },
      ref: message.ref,
      join_ref: message.join_ref ?? null,
    });
  }

  private join(socket: HubSocket, message: WireMessage): void {
    const { topic } = message;
    const config = (message.payload.config ?? {}) as JoinConfig;
    this.joins.push({
      clientId: socket.clientId,
      topic: topic.slice(TOPIC_PREFIX.length),
      private: config.private === true,
      filters: (config.postgres_changes ?? []).map((item) => item.filter),
    });
    this.removeMember(topic, socket);
    const member: Member = {
      socket,
      joinRef: message.join_ref ?? message.ref,
      config,
      meta: null,
    };
    this.topics.set(topic, [...(this.topics.get(topic) ?? []), member]);
    this.reply(socket, message, {
      postgres_changes: (config.postgres_changes ?? []).map((item, index) => ({
        ...item,
        id: index + 1,
      })),
    });
    if (config.presence?.enabled) {
      socket.deliver({
        topic,
        event: "presence_state",
        payload: this.presenceState(topic),
        ref: null,
      });
    }
  }

  private presenceState(topic: string): Record<string, unknown> {
    const state: Record<string, { metas: Record<string, unknown>[] }> = {};
    for (const member of this.topics.get(topic) ?? []) {
      if (member.meta) {
        const key = member.config.presence?.key ?? "";
        (state[key] ??= { metas: [] }).metas.push(member.meta);
      }
    }
    return state;
  }

  private sendPresenceDiff(
    topic: string,
    member: Member,
    joined: Record<string, unknown> | null,
    left: Record<string, unknown> | null,
  ): void {
    if (!joined && !left) {
      return;
    }
    const key = member.config.presence?.key ?? "";
    for (const target of this.topics.get(topic) ?? []) {
      if (target.config.presence?.enabled) {
        target.socket.deliver({
          topic,
          event: "presence_diff",
          payload: {
            joins: joined ? { [key]: { metas: [joined] } } : {},
            leaves: left ? { [key]: { metas: [left] } } : {},
          },
          ref: null,
        });
      }
    }
  }

  private removeMember(topic: string, socket: HubSocket): void {
    const members = this.topics.get(topic);
    const member = members?.find((entry) => entry.socket === socket);
    if (!members || !member) {
      return;
    }
    this.topics.set(
      topic,
      members.filter((entry) => entry !== member),
    );
    this.sendPresenceDiff(topic, member, null, member.meta);
  }
}

function createTransport(hub: RealtimeHub, clientId: string) {
  return class FakeWebSocket implements HubSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly clientId = clientId;
    readonly url: string;
    readyState = 0;
    bufferedAmount = 0;
    binaryType = "arraybuffer";
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;

    constructor(url: string) {
      this.url = url;
      queueMicrotask(() => {
        if (hub.isOffline(clientId)) {
          this.readyState = 3;
          this.onerror?.({ type: "error" });
          this.onclose?.({ code: 1006 });
          return;
        }
        this.readyState = 1;
        hub.register(this);
        this.onopen?.({ type: "open" });
      });
    }

    send(data: string): void {
      if (this.readyState === 1) {
        hub.receive(this, JSON.parse(data) as WireMessage);
      }
    }

    close(): void {
      if (this.readyState === 3) {
        return;
      }
      this.readyState = 3;
      hub.unregister(this);
      queueMicrotask(() => this.onclose?.({ code: 1000 }));
    }

    deliver(message: WireMessage): void {
      const data = JSON.stringify(message);
      queueMicrotask(() => {
        if (this.readyState === 1) {
          this.onmessage?.({ data });
        }
      });
    }

    drop(): void {
      this.readyState = 3;
      this.onclose?.({ code: 1006 });
    }
  };
}

/** Cliente com o Realtime de verdade ligado ao servidor em memória. */
export function createHubClient(
  hub: RealtimeHub,
  clientId: string,
  extras: Record<string, unknown> = {},
): CoditSupabaseClient {
  const realtime = new RealtimeClient("ws://hub.test/realtime/v1", {
    transport: createTransport(hub, clientId) as never,
    params: { apikey: "test" },
    vsn: "1.0.0",
  });
  return {
    realtime,
    channel: realtime.channel.bind(realtime),
    removeChannel: realtime.removeChannel.bind(realtime),
    getChannels: realtime.getChannels.bind(realtime),
    functions: { invoke: async () => ({ data: null, error: null }) },
    ...extras,
  } as unknown as CoditSupabaseClient;
}

/** Deixa as mensagens em trânsito chegarem (o servidor responde em microtasks). */
export async function flushRealtime(rounds = 30): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await Promise.resolve();
  }
}

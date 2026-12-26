import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_OUTBOX_MAX_ITEMS,
  enqueueChatOutboxItem,
  flushChatOutbox,
  isNetworkSendError,
  readChatOutbox,
  removeChatOutboxItem,
  subscribeChatOutbox,
} from "@/modules/messaging/chat-outbox";
import {
  MessagingValidationError,
  toMessagingServiceError,
} from "@/modules/messaging/messaging-service-core";

const USER = "user-1";
const CONV = "conv-1";

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  vi.stubGlobal("navigator", { onLine: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chat outbox", () => {
  it("enfileira por usuário, preserva a ordem e remove pelo clientId", () => {
    enqueueChatOutboxItem(USER, { conversationId: CONV, content: "um", replyToMessageId: null });
    const queued = enqueueChatOutboxItem(USER, {
      conversationId: CONV,
      content: "dois",
      replyToMessageId: "msg-1",
    });

    expect(queued.map((item) => item.content)).toEqual(["um", "dois"]);
    expect(readChatOutbox("outro-usuario")).toEqual([]);

    const remaining = removeChatOutboxItem(USER, queued[0]!.clientId);
    expect(remaining.map((item) => item.content)).toEqual(["dois"]);
    expect(remaining[0]?.replyToMessageId).toBe("msg-1");
  });

  it("limita o tamanho da fila e ignora conteúdo corrompido", () => {
    for (let i = 0; i < CHAT_OUTBOX_MAX_ITEMS + 5; i += 1) {
      enqueueChatOutboxItem(USER, { conversationId: CONV, content: `m${i}`, replyToMessageId: null });
    }
    expect(readChatOutbox(USER)).toHaveLength(CHAT_OUTBOX_MAX_ITEMS);
    expect(readChatOutbox(USER)[0]?.content).toBe("m5");

    store.set(`codit:chat-outbox:${USER}`, JSON.stringify([{ foo: 1 }, "x"]));
    expect(readChatOutbox(USER)).toEqual([]);
    store.set(`codit:chat-outbox:${USER}`, "{not json");
    expect(readChatOutbox(USER)).toEqual([]);
  });

  it("envia em ordem, para no erro de rede e descarta o que o servidor recusa", async () => {
    for (const content of ["a", "b", "c", "d"]) {
      enqueueChatOutboxItem(USER, { conversationId: CONV, content, replyToMessageId: null });
    }

    const sent: string[] = [];
    const result = await flushChatOutbox(USER, async (item) => {
      if (item.content === "b") {
        throw new MessagingValidationError("Conteúdo recusado.");
      }
      if (item.content === "c") {
        throw new TypeError("Failed to fetch");
      }
      sent.push(item.content);
    });

    expect(sent).toEqual(["a"]);
    expect(result.sent).toBe(1);
    expect(result.dropped.map((item) => item.content)).toEqual(["b"]);
    expect(result.remaining.map((item) => item.content)).toEqual(["c", "d"]);
  });

  const queue = (...contents: string[]) => {
    for (const content of contents) {
      enqueueChatOutboxItem(USER, { conversationId: CONV, content, replyToMessageId: null });
    }
  };
  const failure = (status: number, message: string, code = "") =>
    toMessagingServiceError(
      { message, code },
      { status, table: "chat_messages", operation: "sendConversationMessage.insert" },
    );

  it.each([
    ["sem resposta", 0, "TypeError: Failed to fetch"],
    ["sessão vencida", 401, "JWT expired"],
    ["excesso de pedidos", 429, "Too many requests"],
    ["servidor fora do ar", 503, "upstream connect error"],
  ])("não descarta mensagens por falha passageira: %s", async (_name, status, message) => {
    queue("a", "b");
    const result = await flushChatOutbox(USER, async () => {
      throw failure(status, message);
    });
    expect(result).toMatchObject({ sent: 0, dropped: [] });
    expect(result.remaining.map((item) => item.content)).toEqual(["a", "b"]);
  });

  it("descarta o que o banco recusou de vez", async () => {
    queue("a");
    const result = await flushChatOutbox(USER, async () => {
      throw failure(403, "new row violates row-level security policy", "42501");
    });
    expect(result.dropped).toHaveLength(1);
    expect(result.remaining).toEqual([]);
  });

  it("dois envios ao mesmo tempo não mandam a mesma mensagem", async () => {
    queue("a", "b");
    const sent: string[] = [];
    const send = async (item: { content: string }) => {
      await Promise.resolve();
      sent.push(item.content);
    };
    await Promise.all([flushChatOutbox(USER, send), flushChatOutbox(USER, send)]);
    expect(sent).toEqual(["a", "b"]);
  });

  it("respeita quem cancela ou escreve durante o envio", async () => {
    queue("a", "b", "c");
    const sent: string[] = [];
    await flushChatOutbox(USER, async (item) => {
      sent.push(item.content);
      if (item.content !== "a") return;
      removeChatOutboxItem(USER, readChatOutbox(USER)[1]!.clientId);
      queue("d");
    });
    expect(sent).toEqual(["a", "c", "d"]);
  });

  it("não repete a mensagem se o aparelho não deixa gravar a fila", async () => {
    queue("a");
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    const send = vi.fn(async () => undefined);
    await flushChatOutbox(USER, send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("com o armazenamento cheio, a fila vale enquanto o app está aberto", async () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: (key: string) => store.delete(key),
      },
    });
    queue("a", "b");
    expect(readChatOutbox(USER).map((item) => item.content)).toEqual(["a", "b"]);
    const result = await flushChatOutbox(USER, async () => undefined);
    expect(result).toMatchObject({ sent: 2, remaining: [] });
  });

  it("avisa quando a fila muda, neste ou em outro separador", () => {
    const onStorage: Array<(event: { key: string }) => void> = [];
    Object.assign(window, {
      addEventListener: (_type: string, listener: (event: { key: string }) => void) =>
        onStorage.push(listener),
      removeEventListener: () => onStorage.pop(),
    });
    const listener = vi.fn();
    const stop = subscribeChatOutbox(listener);
    queue("a");
    onStorage[0]!({ key: "codit:chat-outbox:user-1" });
    onStorage[0]!({ key: "codit:theme" });
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    queue("b");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("classifica falhas de rede", () => {
    expect(isNetworkSendError(failure(0, "TypeError: Failed to fetch"))).toBe(true);
    expect(isNetworkSendError(failure(503, "upstream connect error"))).toBe(true);
    expect(isNetworkSendError(failure(401, "JWT expired"))).toBe(false);
    expect(isNetworkSendError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkSendError(new Error("NetworkError when attempting to fetch"))).toBe(true);
    expect(isNetworkSendError(new MessagingValidationError("inválido"))).toBe(false);

    vi.stubGlobal("navigator", { onLine: false });
    expect(isNetworkSendError(new Error("qualquer"))).toBe(true);
  });
});

import { generateKeyPairSync, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  dispatchVoiceCallAnswer,
  dispatchVoiceCallCancel,
  dispatchVoiceCallDecline,
  dispatchVoiceCallPush,
} from "@/modules/notifications/push-notification-service";

// Roda a Edge Function inteira com banco, Realtime e FCM de mentira: o que cada
// aparelho recebe quando alguém atende, recusa ou desiste da chamada.

/** Em variável para o `tsc` do projeto não seguir o código do Deno. */
const FUNCTION_ENTRY: string = "../../supabase/functions/send-push/index.ts";

const uuid = (digit: string) =>
  `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
const ANA = uuid("1");
const BIA = uuid("2");
const CAIO = uuid("3");
const DAVI = uuid("4");
const DIRECT = uuid("5");
const GROUP = uuid("6");
const CALL = uuid("7");
const webhookKey = randomUUID();
const NAMES: Record<string, string> = {
  [ANA]: "ana",
  [BIA]: "bia",
  [CAIO]: "caio",
  [DAVI]: "davi",
};

interface Session {
  id: string;
  conversation_id: string;
  caller_id: string;
  status: string;
  answered_by: string | null;
  end_reason?: string;
}

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

let handler: (request: Request) => Promise<Response>;
let sessions: Session[];
let mutedBy: string[];
let hiddenFor: string[];
let blocks: Array<{ blocker_id: string; blocked_id: string }>;
let pushes: Array<{ to: string; data: Record<string, string>; ttl: string }>;
let events: Array<{
  topic: string;
  event: string;
  payload: Record<string, unknown>;
}>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

function rest(url: URL, init: RequestInit | undefined): Response {
  const table = url.pathname.replace("/rest/v1/", "");
  const eq = (name: string) => url.searchParams.get(name)?.replace(/^eq\./, "");
  const within = (name: string) =>
    (url.searchParams.get(name) ?? "").replace(/^in\.\(|\)$/g, "").split(",");
  const members = {
    [DIRECT]: [ANA, BIA],
    [GROUP]: [ANA, BIA, CAIO, DAVI],
  }[eq("conversation_id") ?? ""];

  if (table.startsWith("rpc/")) return json(true);
  if (table === "chat_conversations") {
    return json([
      eq("id") === GROUP
        ? { id: GROUP, kind: "group", title: "Estudos" }
        : { id: DIRECT, kind: "direct", title: null },
    ]);
  }
  if (table === "chat_conversation_members") {
    const except = url.searchParams.get("user_id")?.replace(/^neq\./, "");
    return json(
      (members ?? [])
        .filter((user_id) => user_id !== except)
        .map((user_id) => ({ user_id })),
    );
  }
  if (table === "public_profiles") {
    return json([{ full_name: "Ana Lima", username: "ana", avatar_url: null }]);
  }
  if (table === "user_blocks") return json(blocks);
  if (table === "profiles") {
    return json(
      within("id").map((id) => ({
        id,
        notification_prefs: {
          mute_all: mutedBy.includes(id),
          hide_push_preview: hiddenFor.includes(id),
        },
      })),
    );
  }
  if (table === "push_devices") {
    return json(
      within("user_id").map((user_id) => ({
        user_id,
        platform: "android",
        token: `aparelho-de-teste-${NAMES[user_id]}`,
      })),
    );
  }
  if (table !== "call_sessions") return json([]);

  if (init?.method === "POST") {
    const row = JSON.parse(String(init.body)) as Session;
    sessions.push({ ...row, answered_by: null });
    return json(null, 201);
  }
  const found = sessions.filter((session) =>
    (["id", "conversation_id", "caller_id", "status"] as const).every(
      (column) =>
        !url.searchParams.has(column) || session[column] === eq(column),
    ),
  );
  if (init?.method === "PATCH") {
    found.forEach((session) =>
      Object.assign(session, JSON.parse(String(init.body))),
    );
    const wantsRows = new Headers(init.headers)
      .get("Prefer")
      ?.includes("representation");
    return wantsRows ? json(found) : new Response(null, { status: 204 });
  }
  return json(found);
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = new URL(String(input));
  if (url.pathname === "/auth/v1/user") {
    const id = new Headers(init?.headers).get("Authorization")?.slice(7);
    return json({ id });
  }
  if (url.pathname === "/realtime/v1/api/broadcast") {
    events.push(
      ...(JSON.parse(String(init?.body)) as { messages: typeof events })
        .messages,
    );
    return json({}, 202);
  }
  if (url.hostname === "oauth2.googleapis.com") {
    return json({ access_token: "google", expires_in: 3600 });
  }
  if (url.hostname === "fcm.googleapis.com") {
    const { message } = JSON.parse(String(init?.body)) as {
      message: {
        token: string;
        data: Record<string, string>;
        android: { ttl: string };
      };
    };
    pushes.push({
      to: message.token.replace("aparelho-de-teste-", ""),
      data: message.data,
      ttl: message.android.ttl,
    });
    return json({});
  }
  return rest(url, init);
}

const send = (userId: string, body: Record<string, unknown>) =>
  handler(
    new Request("https://codit.supabase.co/functions/v1/send-push", {
      method: "POST",
      headers: { Authorization: `Bearer ${userId}` },
      body: JSON.stringify(body),
    }),
  );

/** O cliente de verdade falando com a função de verdade. */
const appOf = (userId: string) =>
  ({
    functions: {
      invoke: async (
        _name: string,
        options: { body: Record<string, unknown> },
      ) => {
        const response = await send(userId, options.body);
        expect(response.status).toBe(200);
        return { data: await response.json(), error: null };
      },
    },
  }) as unknown as CoditSupabaseClient;

const ring = async (conversationId: string) => {
  await dispatchVoiceCallPush(conversationId, appOf(ANA), {
    callId: CALL,
    hasVideo: false,
  });
  expect(sessions).toHaveLength(1);
  pushes = [];
  events = [];
};

/** Quem recebeu push e o que ele diz; aviso que só troca o toque leva "(toque)". */
const notices = () =>
  pushes
    .map(
      ({ to, data }) =>
        `${to}: ${data.category === "voice_call_cancel" ? `${data.title} ${data.body}` : "?"}${data.onlyIfRinging === "true" ? " (toque)" : ""}`,
    )
    .sort();

const signals = () =>
  events
    .map(
      ({ topic, event }) =>
        `${event} > ${topic.replace(/[0-9a-f-]{36}$/, (id) => NAMES[id] ?? "sala")}`,
    )
    .sort();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  pushes = [];
  events = [];
  sessions = [];
  mutedBy = [];
  hiddenFor = [];
  blocks = [];
  const env: Record<string, string> = {
    SUPABASE_URL: "https://codit.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "chave-de-teste",
    FIREBASE_PROJECT_ID: "codit",
    FIREBASE_CLIENT_EMAIL: "teste@codit.iam.gserviceaccount.com",
    FIREBASE_PRIVATE_KEY: privateKey,
    PUSH_WEBHOOK_SECRET: webhookKey,
  };
  vi.stubGlobal("Deno", {
    env: { get: (name: string) => env[name] },
    serve: (serve: typeof handler) => {
      handler = serve;
    },
  });
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  await import(FUNCTION_ENTRY);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("send-push: fim do toque entre aparelhos", () => {
  it("atender no grupo só para o toque de quem atendeu", async () => {
    await ring(GROUP);
    await dispatchVoiceCallAnswer(GROUP, CALL, appOf(BIA));
    expect(notices()).toEqual([
      "bia: Chamada atendida Você atendeu em outro aparelho. (toque)",
    ]);
    expect(signals()).toEqual(["call:answered > codit:user-inbox:bia"]);
    expect(events[0]?.payload.answeredBy).toBe(BIA);

    // No fim do toque, quem não entrou fica com a chamada perdida.
    pushes = [];
    events = [];
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(pushes).toHaveLength(2));
    expect(notices()).toEqual([
      "caio: Chamada perdida Ana Lima ligou no grupo Estudos. (toque)",
      "davi: Chamada perdida Ana Lima ligou no grupo Estudos. (toque)",
    ]);
    // Quem ligou está em chamada: nada de "não atendida" para ele.
    expect(signals()).toEqual([]);
    expect(sessions[0]?.status).toBe("active");
  });

  it("atender na conversa direta não avisa quem ligou", async () => {
    await ring(DIRECT);
    await dispatchVoiceCallAnswer(DIRECT, null, appOf(BIA));
    expect(notices()).toEqual([
      "bia: Chamada atendida Você atendeu em outro aparelho. (toque)",
    ]);
    expect(sessions[0]).toMatchObject({ status: "active", answered_by: BIA });
    pushes = [];
    events = [];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pushes).toEqual([]);
    expect(events).toEqual([]);
  });

  it("recusar avisa quem ligou e os outros aparelhos de quem recusou", async () => {
    await ring(DIRECT);
    await dispatchVoiceCallDecline(DIRECT, CALL, appOf(BIA));
    expect(notices()).toEqual([
      "bia: Chamada recusada Você recusou em outro aparelho. (toque)",
    ]);
    expect(signals()).toEqual([
      "call:cancelled > codit:user-inbox:bia",
      "call:declined > codit:call:sala",
    ]);
    expect(
      events.find(({ event }) => event === "call:declined")?.payload,
    ).toEqual({ userId: BIA, callId: CALL });

    // O celular manda a recusa de novo e o app de quem ligou desliga em seguida:
    // ninguém é avisado outra vez, e recusada não vira perdida.
    pushes = [];
    events = [];
    await dispatchVoiceCallDecline(DIRECT, null, appOf(BIA));
    await dispatchVoiceCallDecline(DIRECT, CALL, appOf(BIA));
    await dispatchVoiceCallCancel(DIRECT, CALL, appOf(ANA));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pushes).toEqual([]);
    expect(events).toEqual([]);
    expect(sessions[0]).toMatchObject({
      status: "cancelled",
      end_reason: "declined",
    });
  });

  it("recusar no grupo mantém o toque dos outros", async () => {
    await ring(GROUP);
    await dispatchVoiceCallDecline(GROUP, CALL, appOf(BIA));
    expect(notices()).toEqual([
      "bia: Chamada recusada Você recusou em outro aparelho. (toque)",
    ]);
    expect(sessions[0]?.status).toBe("ringing");
  });

  it("desligar antes de atenderem deixa a chamada perdida", async () => {
    await ring(DIRECT);
    await dispatchVoiceCallCancel(DIRECT, CALL, appOf(ANA));
    expect(notices()).toEqual([
      "bia: Chamada perdida Ana Lima ligou para você.",
    ]);
    // Aparelho sem internet recebe quando voltar.
    expect(pushes[0]?.ttl).toBe("86400s");
    expect(signals()).toEqual(["call:cancelled > codit:user-inbox:bia"]);
  });

  it("recusada por todos em versão antiga também não vira perdida", async () => {
    await ring(DIRECT);
    await dispatchVoiceCallCancel(DIRECT, CALL, appOf(ANA), { declined: true });
    expect(notices().join()).not.toContain("perdida");
    expect(sessions[0]).toMatchObject({ end_reason: "declined" });
  });

  it("chamada perdida não chega a quem silenciou ou bloqueou", async () => {
    mutedBy = [BIA];
    blocks = [{ blocker_id: CAIO, blocked_id: ANA }];
    await ring(GROUP);
    await dispatchVoiceCallCancel(GROUP, CALL, appOf(ANA));
    expect(notices()).toEqual([
      "davi: Chamada perdida Ana Lima ligou no grupo Estudos. (toque)",
    ]);
  });

  it("quem esconde a prévia não vê quem ligou nem no Android", async () => {
    hiddenFor = [BIA];
    await dispatchVoiceCallPush(GROUP, appOf(ANA), {
      callId: CALL,
      hasVideo: false,
    });
    await dispatchVoiceCallCancel(GROUP, CALL, appOf(ANA));
    const toBia = pushes.filter(({ to }) => to === "bia");
    expect(toBia.map(({ data }) => [data.title, data.body])).toEqual([
      ["Codit", "Chamada recebida. Abra o Codit para responder."],
      ["Codit", "Você tem uma chamada perdida."],
    ]);
    toBia.forEach(({ data }) => {
      expect(JSON.stringify(data)).not.toMatch(/Ana|Estudos/);
      expect(data).toMatchObject({ hidePreview: "true", actorId: "" });
      // Atender e recusar continuam funcionando.
      expect(data.conversationId).toBe(GROUP);
    });
    expect(pushes.find(({ to }) => to === "caio")?.data).toMatchObject({
      actorName: "Ana Lima",
      hidePreview: "false",
    });
  });

  it("só quem ligou encerra o toque de todos", async () => {
    await ring(GROUP);
    const response = await send(BIA, {
      kind: "voice_call_cancel",
      conversationId: GROUP,
      callId: CALL,
    });
    expect(response.status).toBe(403);
    expect(pushes).toEqual([]);
    expect(sessions[0]?.status).toBe("ringing");
  });

  it("sem resposta em 60 s, avisa os dois lados", async () => {
    await ring(DIRECT);
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(pushes).toHaveLength(1));
    expect(notices()).toEqual([
      "bia: Chamada perdida Ana Lima ligou para você.",
    ]);
    expect(signals()).toEqual([
      "call:timeout > codit:user-inbox:ana",
      "call:timeout > codit:user-inbox:bia",
    ]);
  });
});

describe("send-push: mensagem com o app fechado", () => {
  const deliver = (record: Record<string, unknown>) =>
    handler(
      new Request("https://codit.supabase.co/functions/v1/send-push", {
        method: "POST",
        headers: { "x-codit-webhook-secret": webhookKey },
        body: JSON.stringify({
          type: "INSERT",
          table: "chat_messages",
          record: {
            conversation_id: GROUP,
            sender_id: ANA,
            deleted_at: null,
            ...record,
          },
        }),
      }),
    );

  it.each([
    ["text", "Oi, turma", "Oi, turma"],
    ["image", "quadro.png", "[Imagem] quadro.png"],
    ["audio", "Mensagem de voz", "[Áudio] Mensagem de voz"],
    ["file", "lista.pdf", "[Arquivo] lista.pdf"],
    ["code", "print(1)", "[Código] print(1)"],
    ["project_share", "Meu jogo", "[Projeto] Meu jogo"],
  ])(
    "avisa os outros participantes: %s",
    async (message_type, content, body) => {
      const response = await deliver({ message_type, content });
      expect(response.status).toBe(200);
      expect(pushes.map(({ to }) => to).sort()).toEqual([
        "bia",
        "caio",
        "davi",
      ]);
      expect(pushes[0]?.data).toMatchObject({
        title: "Ana Lima em Estudos",
        body,
        linkHref: `/mensagens?c=${GROUP}`,
      });
    },
  );

  it("não avisa mensagem do sistema nem apagada", async () => {
    await deliver({ message_type: "system", content: "Ana entrou no grupo." });
    await deliver({
      message_type: "text",
      content: "x",
      deleted_at: "2026-12-25T12:00:00Z",
    });
    expect(pushes).toEqual([]);
  });
});

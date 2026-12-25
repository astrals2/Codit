import {
  buildRealtimeBroadcastBody,
  CALL_RINGING_TIMEOUT_MS,
  CALL_RINGING_TIMEOUT_SECONDS,
  type RealtimeBroadcastEventInput,
} from "./helpers.ts";

export function supabaseHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };
}

export async function fetchSupabaseRest<T>(
  supabaseUrl: string,
  serviceKey: string,
  pathAndQuery: string,
): Promise<T> {
  const url = `${supabaseUrl.replace(/\/$/, "")}/rest/v1/${pathAndQuery}`;
  const res = await fetch(url, {
    method: "GET",
    headers: supabaseHeaders(serviceKey),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Supabase REST GET ${pathAndQuery} failed (${res.status}): ${detail.slice(0, 200)}`,
    );
  }
  return (await res.json()) as T;
}

export async function callSupabaseRpc<T>(
  supabaseUrl: string,
  serviceKey: string,
  fnName: string,
  params: Record<string, unknown>,
): Promise<T> {
  const url = `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${fnName}`;
  const res = await fetch(url, {
    method: "POST",
    headers: supabaseHeaders(serviceKey),
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Supabase RPC ${fnName} failed (${res.status}): ${detail.slice(0, 200)}`,
    );
  }
  return (await res.json()) as T;
}

export async function deleteDeadPushTokens(
  supabaseUrl: string,
  serviceKey: string,
  tokens: string[],
): Promise<void> {
  if (tokens.length === 0) {
    return;
  }
  const encodedList = tokens
    .map((t) => `"${t.replace(/["\\]/g, "\\$&")}"`)
    .join(",");
  const url = new URL(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/push_devices`);
  url.searchParams.set("token", `in.(${encodedList})`);
  await fetch(url.toString(), {
    method: "DELETE",
    headers: supabaseHeaders(serviceKey),
  }).catch(() => undefined);
}

export async function broadcastRealtimeEvents(
  supabaseUrl: string,
  serviceKey: string,
  messages: ReadonlyArray<RealtimeBroadcastEventInput>,
): Promise<void> {
  if (messages.length === 0) {
    return;
  }
  const url = `${supabaseUrl.replace(/\/$/, "")}/realtime/v1/api/broadcast`;
  await fetch(url, {
    method: "POST",
    headers: supabaseHeaders(serviceKey),
    body: JSON.stringify(buildRealtimeBroadcastBody(messages)),
  }).catch(() => undefined);
}

export async function persistCallSessionRinging(
  supabaseUrl: string,
  serviceKey: string,
  input: {
    callId: string;
    conversationId: string;
    callerId: string;
    hasVideo: boolean;
  },
): Promise<void> {
  const now = Date.now();
  const url = `${supabaseUrl.replace(/\/$/, "")}/rest/v1/call_sessions`;
  await fetch(url, {
    method: "POST",
    headers: {
      ...supabaseHeaders(serviceKey),
      // Nunca sobrescreve uma chamada existente (o `callId` vem do cliente).
      Prefer: "resolution=ignore-duplicates,return=minimal",
    },
    body: JSON.stringify({
      id: input.callId,
      conversation_id: input.conversationId,
      caller_id: input.callerId,
      status: "ringing",
      has_video: input.hasVideo,
      ringing_timeout_seconds: CALL_RINGING_TIMEOUT_SECONDS,
      started_at: new Date(now).toISOString(),
      expires_at: new Date(now + CALL_RINGING_TIMEOUT_MS).toISOString(),
    }),
  }).catch(() => undefined);
}

/** Dono de um `callId` já gravado, para não aceitar o id de outra chamada. */
export async function findCallSessionOwner(
  supabaseUrl: string,
  serviceKey: string,
  callId: string,
): Promise<{ conversation_id: string; caller_id: string } | null> {
  const rows = await fetchSupabaseRest<
    Array<{ conversation_id: string; caller_id: string }>
  >(
    supabaseUrl,
    serviceKey,
    `call_sessions?id=eq.${encodeURIComponent(callId)}&select=conversation_id,caller_id&limit=1`,
  );
  return rows[0] ?? null;
}

export async function readCallSessionState(
  supabaseUrl: string,
  serviceKey: string,
  callId: string,
  conversationId: string,
): Promise<{ status: string; answeredBy: string | null }> {
  try {
    const rows = await fetchSupabaseRest<
      Array<{ status: string; answered_by: string | null }>
    >(
      supabaseUrl,
      serviceKey,
      `call_sessions?id=eq.${encodeURIComponent(callId)}&conversation_id=eq.${encodeURIComponent(conversationId)}&select=status,answered_by&limit=1`,
    );
    return {
      status: rows[0]?.status ?? "ringing",
      answeredBy: rows[0]?.answered_by ?? null,
    };
  } catch {
    // Sem resposta do banco não dá para saber: não declara "não atendida", porque
    // isso derrubava chamadas em andamento.
    return { status: "unknown", answeredBy: null };
  }
}

/** Devolve se a chamada mudou: `false` quando ela já não estava como o filtro pede. */
export async function updateCallSessionStatusInDb(
  supabaseUrl: string,
  serviceKey: string,
  callId: string,
  conversationId: string,
  patch: Record<string, unknown>,
  onlyIfRinging = false,
): Promise<boolean> {
  // Filtra também pela conversa: um membro só altera chamadas da conversa dele.
  const base = `id=eq.${encodeURIComponent(callId)}&conversation_id=eq.${encodeURIComponent(conversationId)}`;
  const filter = onlyIfRinging ? `${base}&status=eq.ringing` : base;
  const url = `${supabaseUrl.replace(/\/$/, "")}/rest/v1/call_sessions?${filter}`;
  try {
    const response = await fetch(`${url}&select=id`, {
      method: "PATCH",
      headers: {
        ...supabaseHeaders(serviceKey),
        Prefer: "return=representation",
      },
      body: JSON.stringify(patch),
    });
    return response.ok && ((await response.json()) as unknown[]).length > 0;
  } catch {
    return false;
  }
}

/** Chamada que ainda toca na conversa (a mais recente), para quando o cliente não manda o callId. */
export async function findRingingCallIdForConversation(
  supabaseUrl: string,
  serviceKey: string,
  conversationId: string,
): Promise<string | null> {
  try {
    const rows = await fetchSupabaseRest<Array<{ id?: string }>>(
      supabaseUrl,
      serviceKey,
      `call_sessions?conversation_id=eq.${encodeURIComponent(conversationId)}&status=eq.ringing&select=id&order=started_at.desc&limit=1`,
    );
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

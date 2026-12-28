// RPCs do Codit Connect. Quem é o usuário e se ele está na conversa, o servidor decide.

import type { CoditSupabaseClient } from "@/lib/supabase/client";

export type CompanionErrorCode =
  | "not_allowed"
  | "rate_limited"
  | "invalid"
  | "blocked"
  | "unavailable";

/** Só o código: a tela traduz. O segredo nunca entra na mensagem. */
export class CompanionError extends Error {
  constructor(readonly code: CompanionErrorCode) {
    super(`companion_${code}`);
    this.name = "CompanionError";
  }
}

function toCompanionError(message: string | undefined): CompanionError {
  if (message?.includes("companion_not_allowed")) return new CompanionError("not_allowed");
  if (message?.includes("companion_rate_limited")) return new CompanionError("rate_limited");
  return new CompanionError("unavailable");
}

export interface CompanionPairing {
  id: string;
  token: string;
  code: string;
  primaryKey: string;
  expiresAt: number;
}

export async function createCompanionPairing(
  client: CoditSupabaseClient,
  conversationId: string,
): Promise<CompanionPairing> {
  const { data, error } = await client.rpc("create_companion_session", {
    p_conversation_id: conversationId,
  });
  const row = data?.[0];
  if (error || !row) {
    throw toCompanionError(error?.message);
  }
  return {
    id: row.id,
    token: row.token,
    code: row.code,
    primaryKey: row.primary_key,
    expiresAt: Date.parse(row.expires_at),
  };
}

export interface CompanionClaim {
  id: string;
  callTitle: string | null;
}

export async function claimCompanionPairing(
  client: CoditSupabaseClient,
  secret: string,
  deviceLabel: string,
): Promise<CompanionClaim> {
  const { data, error } = await client.rpc("claim_companion_session", {
    p_secret: secret,
    p_device_label: deviceLabel,
  });
  const row = data?.[0];
  if (error || !row) {
    throw toCompanionError(error?.message);
  }
  if (row.result !== "ok" || !row.id) {
    throw new CompanionError(row.result === "blocked" ? "blocked" : "invalid");
  }
  return { id: row.id, callTitle: row.call_title };
}

export interface CompanionState {
  status: "waiting" | "requested" | "approved" | "ended";
  deviceLabel: string | null;
  expiresAt: number;
}

/** `null` quando não deu para perguntar; sessão que sumiu conta como encerrada. */
export async function readCompanionState(
  client: CoditSupabaseClient,
  sessionId: string,
): Promise<CompanionState | null> {
  try {
    const { data, error } = await client.rpc("get_companion_session", {
      p_session_id: sessionId,
    });
    if (error) {
      return null;
    }
    const row = data?.[0];
    return row
      ? {
          status: row.status,
          deviceLabel: row.device_label,
          expiresAt: Date.parse(row.expires_at),
        }
      : { status: "ended", deviceLabel: null, expiresAt: 0 };
  } catch {
    return null;
  }
}

export async function approveCompanionPairing(
  client: CoditSupabaseClient,
  pairing: Pick<CompanionPairing, "id" | "primaryKey">,
): Promise<boolean> {
  const { data, error } = await client.rpc("approve_companion_session", {
    p_session_id: pairing.id,
    p_primary_key: pairing.primaryKey,
  });
  if (error) {
    throw toCompanionError(error.message);
  }
  return data === true;
}

/** Sem rede a sessão ainda vence sozinha, e a mídia já parou nos dois lados. */
export async function endCompanionPairing(
  client: CoditSupabaseClient,
  sessionId: string,
): Promise<void> {
  try {
    await client.rpc("end_companion_session", { p_session_id: sessionId });
  } catch {
    // Nada a fazer aqui.
  }
}

"use client";

// Cache compartilhado de presença: agrupa as consultas das listas em uma só,
// acompanha mudanças por Realtime privado e revalida para expirar quem saiu.

import { useCallback, useSyncExternalStore } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import {
  PRESENCE_HEARTBEAT_MS,
  resolvePresence,
  type PresencePreference,
  type PresenceRecord,
  type ResolvedPresence,
} from "@/modules/profiles/presence";

const REVALIDATE_MS = 60_000;
const REALTIME_FILTER_LIMIT = 100;

const records = new Map<string, PresenceRecord>();
const snapshots = new Map<string, ResolvedPresence>();
const listeners = new Map<string, Set<() => void>>();
const pending = new Set<string>();

let viewerId: string | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let channelTimer: ReturnType<typeof setTimeout> | null = null;
let revalidateTimer: ReturnType<typeof setInterval> | null = null;
let channelKey = "";
let removeChannel: (() => void) | null = null;

function publish(userId: string) {
  const record = records.get(userId);
  const next = record ? resolvePresence(record) : null;
  const previous = snapshots.get(userId) ?? null;
  if (
    next?.presence === previous?.presence &&
    next?.emoji === previous?.emoji &&
    next?.text === previous?.text &&
    next?.activity === previous?.activity &&
    next?.activityKind === previous?.activityKind
  ) {
    return;
  }
  if (next) {
    snapshots.set(userId, next);
  } else {
    snapshots.delete(userId);
  }
  listeners.get(userId)?.forEach((listener) => listener());
}

async function fetchPresence(userIds: string[]) {
  const client = getSupabaseClient();
  if (!client || !viewerId || userIds.length === 0) {
    return;
  }
  const requester = viewerId;
  const { data, error } = await client
    .from("profile_presence")
    // "*" mantém os indicadores em bancos ainda sem as colunas de atividade.
    .select("*")
    .in("user_id", userIds);
  // Sem a migração aplicada (ou offline) a interface segue sem indicadores.
  if (error || !data || requester !== viewerId) {
    return;
  }
  for (const row of data) {
    records.set(row.user_id, row);
    publish(row.user_id);
  }
}

function scheduleFetch(userId: string) {
  pending.add(userId);
  flushTimer ??= setTimeout(() => {
    flushTimer = null;
    const ids = [...pending];
    pending.clear();
    void fetchPresence(ids);
  }, 40);
}

function syncChannel() {
  channelTimer = null;
  const ids = [...listeners.keys()].sort().slice(0, REALTIME_FILTER_LIMIT);
  const key = viewerId && ids.length > 0 ? `${viewerId}|${ids.join(",")}` : "";
  if (key === channelKey) {
    return;
  }
  channelKey = key;
  removeChannel?.();
  removeChannel = null;

  const client = getSupabaseClient();
  if (!key || !client || typeof client.channel !== "function") {
    return;
  }

  const topic = `codit:presence:${viewerId}`;
  const buildChannel = () => client
    .channel(topic, { config: { private: true } })
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "profile_presence",
        filter: `user_id=in.(${ids.join(",")})`,
      },
      (payload) => {
        const row = payload.new as (PresenceRecord & { user_id?: string }) | null;
        if (row?.user_id) {
          records.set(row.user_id, row);
          publish(row.user_id);
        }
      },
    );
  removeChannel = openResilientChannel(client, buildChannel, {
    onResume: () => void fetchPresence([...listeners.keys()]),
  });
}

function scheduleChannelSync() {
  if (channelTimer) {
    clearTimeout(channelTimer);
  }
  channelTimer = setTimeout(syncChannel, 500);
}

function subscribe(userId: string, listener: () => void): () => void {
  let set = listeners.get(userId);
  if (!set) {
    set = new Set();
    listeners.set(userId, set);
    scheduleFetch(userId);
    scheduleChannelSync();
  }
  set.add(listener);
  revalidateTimer ??= setInterval(() => {
    void fetchPresence([...listeners.keys()]);
    listeners.forEach((_, id) => publish(id));
  }, REVALIDATE_MS);

  return () => {
    const current = listeners.get(userId);
    current?.delete(listener);
    if (current && current.size === 0) {
      listeners.delete(userId);
      scheduleChannelSync();
    }
    if (listeners.size === 0 && revalidateTimer) {
      clearInterval(revalidateTimer);
      revalidateTimer = null;
    }
  };
}

/** Troca de conta zera o cache para não vazar dados entre usuários. */
export function setPresenceViewer(userId: string | null): void {
  if (userId === viewerId) {
    return;
  }
  viewerId = userId;
  records.clear();
  [...listeners.keys()].forEach((id) => {
    publish(id);
    if (userId) {
      scheduleFetch(id);
    }
  });
  scheduleChannelSync();
}

export function usePresence(
  userId: string | null | undefined,
): ResolvedPresence | null {
  const subscribeToUser = useCallback(
    (listener: () => void) =>
      userId ? subscribe(userId, listener) : () => undefined,
    [userId],
  );
  return useSyncExternalStore(
    subscribeToUser,
    () => (userId ? (snapshots.get(userId) ?? null) : null),
    () => null,
  );
}

/** Busca de novo após uma mudança própria, sem esperar o Realtime. */
export function refreshPresence(userId: string): void {
  scheduleFetch(userId);
}

export function startPresenceHeartbeat(userId: string): () => void {
  const client = getSupabaseClient();
  if (!client || typeof client.rpc !== "function") {
    return () => undefined;
  }

  const beat = async () => {
    if (document.visibilityState !== "visible" || !navigator.onLine) {
      return;
    }
    const { error } = await client.rpc("touch_profile_presence");
    if (!error) {
      scheduleFetch(userId);
    }
  };

  void beat();
  const timer = setInterval(() => void beat(), PRESENCE_HEARTBEAT_MS);
  const onVisible = () => void beat();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export async function saveProfilePresence(
  userId: string,
  input: {
    presence: PresencePreference;
    text: string;
    emoji: string;
    expiresAt: string | null;
  },
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase não configurado.");
  }
  await assertAuthenticatedUserMatches(
    userId,
    client,
    (message) => new Error(message),
  );
  const { error } = await client.rpc("set_profile_presence", {
    p_presence: input.presence,
    p_status_text: input.text.trim() || null,
    p_status_emoji: input.emoji.trim() || null,
    p_expires_at: input.expiresAt,
  });
  if (error) {
    throw new Error("Não foi possível salvar seu status. Tente novamente.");
  }
  scheduleFetch(userId);
}

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { adoptNewerNativeSession } from "@/lib/codit-native-bridge";
import { isNativeHandoffRoute } from "@/lib/native-oauth";
import {
  getRuntimeSupabaseConfig,
  SupabaseConfigError,
} from "@/lib/supabase/config";
import type { Database } from "@/lib/supabase/database.types";
import { fetchWithDeadline } from "@/lib/supabase/fetch-with-deadline";
import { keepRealtimeAlive } from "@/lib/supabase/realtime-keepalive";

export type CoditSupabaseClient = SupabaseClient<Database>;

export const AUTH_STORAGE_KEY = "codit-supabase-auth";

let cachedClient: CoditSupabaseClient | null = null;
let cachedConfigKey: string | null = null;
let stopKeepAlive: (() => void) | null = null;

export function getSupabaseClient(): CoditSupabaseClient | null {
  const config = getRuntimeSupabaseConfig();
  if (!config) {
    return null;
  }

  const configKey = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedConfigKey === configKey) {
    return cachedClient;
  }

  const isBrowser = typeof window !== "undefined";
  const detectSession = isBrowser && !isNativeHandoffRoute();

  adoptNewerNativeSession(AUTH_STORAGE_KEY);
  cachedClient = createClient<Database>(config.url, config.anonKey, {
    auth: {
      flowType: "pkce",
      persistSession: isBrowser,
      autoRefreshToken: isBrowser,
      detectSessionInUrl: detectSession,
      storageKey: AUTH_STORAGE_KEY,
    },
    global: { fetch: fetchWithDeadline },
    // O relógio da página é estrangulado em segundo plano; no Worker o
    // heartbeat segue no ritmo e o servidor não derruba a conexão.
    realtime: { worker: isBrowser && typeof Worker !== "undefined" },
  });
  cachedConfigKey = configKey;
  stopKeepAlive?.();
  stopKeepAlive =
    isBrowser && typeof document !== "undefined"
      ? keepRealtimeAlive(cachedClient)
      : null;

  return cachedClient;
}

export function requireSupabaseClient(): CoditSupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new SupabaseConfigError();
  }
  return client;
}

export function resetSupabaseClientForTests(): void {
  stopKeepAlive?.();
  stopKeepAlive = null;
  cachedClient = null;
  cachedConfigKey = null;
}

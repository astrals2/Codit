// Regras puras de presença e status personalizado.

import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
export type PresencePreference = "online" | "idle" | "dnd" | "invisible";
export type VisiblePresence = "online" | "idle" | "dnd" | "offline";
export type StatusExpiryOption = "never" | "1h" | "4h" | "today" | "7d";
/** "game": jogo informado à mão (PRIV-01); "study": lição aberta (opt-in). */
export type ActivityKind = "game" | "study";

export const STATUS_TEXT_MAX = 60;
export const STATUS_EMOJI_MAX = 8;

/** Sem sinal do app há mais que isso, o usuário aparece offline. */
export const PRESENCE_STALE_MS = 5 * 60_000;
export const PRESENCE_HEARTBEAT_MS = 2 * 60_000;

export const PRESENCE_LABELS: Record<VisiblePresence, string> = {
  online: "Online",
  idle: "Ausente",
  dnd: "Não perturbe",
  offline: "Offline",
};

export const PRESENCE_PREFERENCE_OPTIONS: ReadonlyArray<{
  id: PresencePreference;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
}> = [
  { id: "online", labelKey: "presence.online", descriptionKey: "presence.onlineHint" },
  { id: "idle", labelKey: "presence.idle", descriptionKey: "presence.idleHint" },
  { id: "dnd", labelKey: "presence.dnd", descriptionKey: "presence.dndHint" },
  { id: "invisible", labelKey: "presence.invisible", descriptionKey: "presence.invisibleHint" },
];

export const STATUS_EXPIRY_OPTIONS: ReadonlyArray<{
  id: StatusExpiryOption;
  labelKey: TranslationKey;
}> = [
  { id: "never", labelKey: "statusExpiry.never" },
  { id: "1h", labelKey: "statusExpiry.1h" },
  { id: "4h", labelKey: "statusExpiry.4h" },
  { id: "today", labelKey: "statusExpiry.today" },
  { id: "7d", labelKey: "statusExpiry.7d" },
];

export function computeStatusExpiry(
  option: StatusExpiryOption,
  now: Date = new Date(),
): string | null {
  const hour = 3_600_000;
  switch (option) {
    case "never":
      return null;
    case "1h":
      return new Date(now.getTime() + hour).toISOString();
    case "4h":
      return new Date(now.getTime() + 4 * hour).toISOString();
    case "today": {
      const end = new Date(now);
      end.setHours(23, 59, 59, 0);
      // Nos últimos segundos do dia a data já estaria no passado para o servidor.
      return new Date(Math.max(end.getTime(), now.getTime() + 60_000)).toISOString();
    }
    case "7d":
      return new Date(now.getTime() + 7 * 24 * hour).toISOString();
  }
}

export interface PresenceRecord {
  presence: VisiblePresence;
  status_emoji: string | null;
  status_text: string | null;
  expires_at: string | null;
  last_seen_at: string | null;
  activity_name?: string | null;
  activity_seen_at?: string | null;
  activity_kind?: ActivityKind | null;
}

export interface ResolvedPresence {
  presence: VisiblePresence;
  emoji: string | null;
  text: string | null;
  activity: string | null;
  activityKind: ActivityKind | null;
}

export function resolvePresence(
  record: PresenceRecord,
  now: number = Date.now(),
): ResolvedPresence {
  const seen = record.last_seen_at ? Date.parse(record.last_seen_at) : Number.NaN;
  const isFresh = !Number.isNaN(seen) && now - seen < PRESENCE_STALE_MS;
  const expired = record.expires_at ? Date.parse(record.expires_at) <= now : false;

  const presence = isFresh ? record.presence : "offline";
  const playing = record.activity_seen_at
    ? now - Date.parse(record.activity_seen_at) < PRESENCE_STALE_MS
    : false;

  const activity =
    playing && presence !== "offline" ? (record.activity_name ?? null) : null;

  return {
    presence,
    emoji: expired ? null : record.status_emoji,
    text: expired ? null : record.status_text,
    activity,
    // Linhas anteriores ao tipo de atividade eram sempre jogo.
    activityKind: activity
      ? record.activity_kind === "study"
        ? "study"
        : "game"
      : null,
  };
}

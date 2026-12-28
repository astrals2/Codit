import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { z } from "zod";
import type {
  NotificationCategory,
  NotificationPreferencesJson,
} from "@/lib/supabase/database.types";
import { uuidSchema } from "@/modules/social/social-schemas";

export const NOTIFICATION_CATEGORY_KEYS = [
  "messages",
  "voice_calls",
  "project_likes",
  "project_comments",
  "friend_requests",
  "friend_accepted",
  "group_invites",
  "classrooms",
  "achievements",
  "duels",
  "streaks",
] as const;

export type NotificationPreferenceCategoryKey =
  (typeof NOTIFICATION_CATEGORY_KEYS)[number];

export const MAX_MUTED_CONVERSATIONS = 100;

export interface NotificationCategoryMeta {
  key: NotificationPreferenceCategoryKey;
  rowCategory: NotificationCategory;
  label: TranslationKey;
  description: TranslationKey;
}

export const NOTIFICATION_CATEGORY_CATALOG: ReadonlyArray<NotificationCategoryMeta> =
  [
    {
      key: "messages",
      rowCategory: "message",
      label: "notificationCatalog.messages.label",
      description: "notificationCatalog.messages.description",
    },
    {
      key: "voice_calls",
      rowCategory: "voice_call",
      label: "notificationCatalog.voice_calls.label",
      description: "notificationCatalog.voice_calls.description",
    },
    {
      key: "project_likes",
      rowCategory: "project_like",
      label: "notificationCatalog.project_likes.label",
      description: "notificationCatalog.project_likes.description",
    },
    {
      key: "project_comments",
      rowCategory: "project_comment",
      label: "notificationCatalog.project_comments.label",
      description: "notificationCatalog.project_comments.description",
    },
    {
      key: "friend_requests",
      rowCategory: "friend_request",
      label: "notificationCatalog.friend_requests.label",
      description: "notificationCatalog.friend_requests.description",
    },
    {
      key: "friend_accepted",
      rowCategory: "friend_accepted",
      label: "notificationCatalog.friend_accepted.label",
      description: "notificationCatalog.friend_accepted.description",
    },
    {
      key: "group_invites",
      rowCategory: "group_invite",
      label: "notificationCatalog.group_invites.label",
      description: "notificationCatalog.group_invites.description",
    },
    {
      key: "classrooms",
      rowCategory: "classroom",
      label: "notificationCatalog.classrooms.label",
      description: "notificationCatalog.classrooms.description",
    },
    {
      key: "achievements",
      rowCategory: "achievement",
      label: "notificationCatalog.achievements.label",
      description: "notificationCatalog.achievements.description",
    },
    {
      key: "duels",
      rowCategory: "duel",
      label: "notificationCatalog.duels.label",
      description: "notificationCatalog.duels.description",
    },
    {
      key: "streaks",
      rowCategory: "streak",
      label: "notificationCatalog.streaks.label",
      description: "notificationCatalog.streaks.description",
    },
  ];

export const DEFAULT_DAILY_REMINDER_TIME = "19:00";
export const DEFAULT_QUIET_HOURS_START = "22:00";
export const DEFAULT_QUIET_HOURS_END = "07:00";
const DAILY_REMINDER_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Aceita apenas fusos IANA válidos (verificado com Intl); caso contrário usa o fallback. */
export function normalizeTimezone(
  candidate: unknown,
  fallback = "UTC",
): string {
  if (
    typeof candidate !== "string" ||
    candidate.length === 0 ||
    candidate.length > 64
  ) {
    return fallback;
  }
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: candidate });
    return candidate;
  } catch {
    return fallback;
  }
}

export function normalizeDailyReminderTime(
  candidate: unknown,
  fallback = DEFAULT_DAILY_REMINDER_TIME,
): string {
  if (typeof candidate === "string" && DAILY_REMINDER_TIME_RE.test(candidate)) {
    return candidate;
  }
  return fallback;
}

export interface NotificationPreferences {
  muteAll: boolean;
  toastEnabled: boolean;
  soundEnabled: boolean;
  browserPushEnabled: boolean;
  hidePushPreview: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  /** Fuso IANA usado pelo servidor para avaliar o horário de silêncio. */
  quietHoursTimezone: string;
  categories: Record<NotificationPreferenceCategoryKey, boolean>;
  mutedConversationIds: string[];
}

export function createDefaultNotificationPreferences(): NotificationPreferences {
  return {
    muteAll: false,
    toastEnabled: true,
    soundEnabled: true,
    browserPushEnabled: false,
    hidePushPreview: false,
    dailyReminderEnabled: false,
    dailyReminderTime: DEFAULT_DAILY_REMINDER_TIME,
    quietHoursEnabled: false,
    quietHoursStart: DEFAULT_QUIET_HOURS_START,
    quietHoursEnd: DEFAULT_QUIET_HOURS_END,
    quietHoursTimezone: "UTC",
    categories: {
      messages: true,
      voice_calls: true,
      project_likes: true,
      project_comments: true,
      friend_requests: true,
      friend_accepted: true,
      group_invites: true,
      classrooms: true,
      achievements: true,
      duels: true,
      streaks: true,
    },
    mutedConversationIds: [],
  };
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences =
  createDefaultNotificationPreferences();

export const notificationPreferencesSchema = z.object({
  muteAll: z.boolean(),
  toastEnabled: z.boolean(),
  soundEnabled: z.boolean(),
  browserPushEnabled: z.boolean(),
  hidePushPreview: z.boolean(),
  dailyReminderEnabled: z.boolean(),
  dailyReminderTime: z.string().regex(DAILY_REMINDER_TIME_RE),
  quietHoursEnabled: z.boolean(),
  quietHoursStart: z.string().regex(DAILY_REMINDER_TIME_RE),
  quietHoursEnd: z.string().regex(DAILY_REMINDER_TIME_RE),
  quietHoursTimezone: z.string().min(1).max(64),
  categories: z.object({
    messages: z.boolean(),
    voice_calls: z.boolean(),
    project_likes: z.boolean(),
    project_comments: z.boolean(),
    friend_requests: z.boolean(),
    friend_accepted: z.boolean(),
    group_invites: z.boolean(),
    classrooms: z.boolean(),
    achievements: z.boolean(),
    duels: z.boolean(),
    streaks: z.boolean(),
  }),
  mutedConversationIds: z.array(uuidSchema).max(MAX_MUTED_CONVERSATIONS),
});

export const messageNotifyPayloadSchema = z.object({
  conversationId: uuidSchema,
  conversationTitle: z.string().trim().max(120).optional(),
  isGroup: z.boolean().optional(),
  senderId: uuidSchema,
  senderName: z.string().trim().max(120).optional(),
  senderUsername: z.string().trim().max(40).optional(),
  senderAvatarUrl: z.string().nullable().optional(),
  preview: z.string().trim().max(240).optional(),
  sentAt: z.string().optional(),
});

export type MessageNotifyPayload = z.infer<typeof messageNotifyPayloadSchema>;

function pickBoolean(candidate: unknown, fallback: boolean): boolean {
  return typeof candidate === "boolean" ? candidate : fallback;
}

function normalizeMutedConversationIds(rawIds: unknown): string[] {
  if (!Array.isArray(rawIds)) {
    return [];
  }

  const seen = new Set<string>();
  const validIds: string[] = [];

  for (const item of rawIds) {
    if (validIds.length >= MAX_MUTED_CONVERSATIONS) {
      break;
    }
    const parsed = uuidSchema.safeParse(item);
    if (parsed.success && !seen.has(parsed.data)) {
      seen.add(parsed.data);
      validIds.push(parsed.data);
    }
  }

  return validIds;
}

export function normalizeNotificationPreferences(
  raw: unknown,
): NotificationPreferences {
  const defaults = createDefaultNotificationPreferences();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }

  const record = raw as Record<string, unknown>;
  const rawCategories =
    record.categories && typeof record.categories === "object"
      ? (record.categories as Record<string, unknown>)
      : {};

  return {
    muteAll: pickBoolean(record.muteAll ?? record.mute_all, defaults.muteAll),
    toastEnabled: pickBoolean(
      record.toastEnabled ?? record.toast_enabled,
      defaults.toastEnabled,
    ),
    soundEnabled: pickBoolean(
      record.soundEnabled ?? record.sound_enabled,
      defaults.soundEnabled,
    ),
    browserPushEnabled: pickBoolean(
      record.browserPushEnabled ?? record.browser_push_enabled,
      defaults.browserPushEnabled,
    ),
    hidePushPreview: pickBoolean(
      record.hidePushPreview ?? record.hide_push_preview,
      defaults.hidePushPreview,
    ),
    dailyReminderEnabled: pickBoolean(
      record.dailyReminderEnabled ?? record.daily_reminder_enabled,
      defaults.dailyReminderEnabled,
    ),
    dailyReminderTime: normalizeDailyReminderTime(
      record.dailyReminderTime ?? record.daily_reminder_time,
      defaults.dailyReminderTime,
    ),
    quietHoursEnabled: pickBoolean(
      record.quietHoursEnabled ?? record.quiet_hours_enabled,
      defaults.quietHoursEnabled,
    ),
    quietHoursStart: normalizeDailyReminderTime(
      record.quietHoursStart ?? record.quiet_hours_start,
      defaults.quietHoursStart,
    ),
    quietHoursEnd: normalizeDailyReminderTime(
      record.quietHoursEnd ?? record.quiet_hours_end,
      defaults.quietHoursEnd,
    ),
    quietHoursTimezone: normalizeTimezone(
      record.quietHoursTimezone ?? record.quiet_hours_timezone,
      defaults.quietHoursTimezone,
    ),
    categories: {
      messages: pickBoolean(
        rawCategories.messages,
        defaults.categories.messages,
      ),
      voice_calls: pickBoolean(
        rawCategories.voice_calls,
        defaults.categories.voice_calls,
      ),
      project_likes: pickBoolean(
        rawCategories.project_likes,
        defaults.categories.project_likes,
      ),
      project_comments: pickBoolean(
        rawCategories.project_comments,
        defaults.categories.project_comments,
      ),
      friend_requests: pickBoolean(
        rawCategories.friend_requests,
        defaults.categories.friend_requests,
      ),
      friend_accepted: pickBoolean(
        rawCategories.friend_accepted,
        defaults.categories.friend_accepted,
      ),
      group_invites: pickBoolean(
        rawCategories.group_invites,
        defaults.categories.group_invites,
      ),
      classrooms: pickBoolean(
        rawCategories.classrooms,
        defaults.categories.classrooms,
      ),
      achievements: pickBoolean(
        rawCategories.achievements,
        defaults.categories.achievements,
      ),
      duels: pickBoolean(rawCategories.duels, defaults.categories.duels),
      streaks: pickBoolean(
        rawCategories.streaks,
        defaults.categories.streaks,
      ),
    },
    mutedConversationIds: normalizeMutedConversationIds(
      record.mutedConversationIds ?? record.muted_conversation_ids,
    ),
  };
}

export function toDatabaseNotificationPrefs(
  prefs: NotificationPreferences,
): NotificationPreferencesJson {
  const normalized = normalizeNotificationPreferences(prefs);
  return {
    mute_all: normalized.muteAll,
    toast_enabled: normalized.toastEnabled,
    sound_enabled: normalized.soundEnabled,
    // Ligar ou desligar o push vale para cada aparelho, que se registra ou sai da
    // lista de envio. Gravar "false" aqui calava também o celular da pessoa.
    browser_push_enabled: true,
    hide_push_preview: normalized.hidePushPreview,
    daily_reminder_enabled: normalized.dailyReminderEnabled,
    daily_reminder_time: normalized.dailyReminderTime,
    quiet_hours_enabled: normalized.quietHoursEnabled,
    quiet_hours_start: normalized.quietHoursStart,
    quiet_hours_end: normalized.quietHoursEnd,
    quiet_hours_timezone: normalized.quietHoursTimezone,
    categories: {
      messages: normalized.categories.messages,
      voice_calls: normalized.categories.voice_calls,
      project_likes: normalized.categories.project_likes,
      project_comments: normalized.categories.project_comments,
      friend_requests: normalized.categories.friend_requests,
      friend_accepted: normalized.categories.friend_accepted,
      group_invites: normalized.categories.group_invites,
      classrooms: normalized.categories.classrooms,
      achievements: normalized.categories.achievements,
      duels: normalized.categories.duels,
      streaks: normalized.categories.streaks,
    },
    muted_conversation_ids: [...normalized.mutedConversationIds],
  };
}

export function mapRowCategoryToPrefKey(
  category: NotificationCategory,
): NotificationPreferenceCategoryKey {
  switch (category) {
    case "message":
      return "messages";
    case "voice_call":
      return "voice_calls";
    case "project_like":
      return "project_likes";
    case "project_comment":
      return "project_comments";
    case "friend_request":
      return "friend_requests";
    case "friend_accepted":
      return "friend_accepted";
    case "group_invite":
      return "group_invites";
    case "classroom":
      return "classrooms";
    case "achievement":
    case "applause":
      return "achievements";
    case "duel":
      return "duels";
    case "streak":
      return "streaks";
  }
}

export function isNotificationCategoryAllowed(
  prefs: NotificationPreferences,
  category: NotificationCategory,
): boolean {
  if (prefs.muteAll) {
    return false;
  }
  const prefKey = mapRowCategoryToPrefKey(category);
  return prefs.categories[prefKey] !== false;
}

export function isConversationMuted(
  prefs: NotificationPreferences,
  conversationId: string | null | undefined,
): boolean {
  if (!conversationId) {
    return false;
  }
  return prefs.mutedConversationIds.includes(conversationId);
}

export interface NotificationDeliveryDecision {
  allowFeed: boolean;
  allowBadge: boolean;
  allowToast: boolean;
  allowSound: boolean;
  allowBrowserPush: boolean;
}

export function shouldDeliverNotification(
  prefs: NotificationPreferences,
  category: NotificationCategory,
  options?: { conversationId?: string | null },
): NotificationDeliveryDecision {
  const categoryAllowed = isNotificationCategoryAllowed(prefs, category);
  const conversationMuted =
    (category === "message" ||
      category === "voice_call" ||
      category === "group_invite") &&
    isConversationMuted(prefs, options?.conversationId);

  const allowFeed = categoryAllowed && !conversationMuted;

  return {
    allowFeed,
    allowBadge: allowFeed,
    allowToast: allowFeed && prefs.toastEnabled,
    allowSound: allowFeed && prefs.soundEnabled,
    allowBrowserPush: allowFeed && prefs.browserPushEnabled,
  };
}

export function isDefaultNotificationPreferences(
  prefs: NotificationPreferences,
): boolean {
  const defaults = createDefaultNotificationPreferences();
  return (
    prefs.muteAll === defaults.muteAll &&
    prefs.toastEnabled === defaults.toastEnabled &&
    prefs.soundEnabled === defaults.soundEnabled &&
    prefs.hidePushPreview === defaults.hidePushPreview &&
    prefs.dailyReminderEnabled === defaults.dailyReminderEnabled &&
    prefs.dailyReminderTime === defaults.dailyReminderTime &&
    prefs.quietHoursEnabled === defaults.quietHoursEnabled &&
    prefs.quietHoursStart === defaults.quietHoursStart &&
    prefs.quietHoursEnd === defaults.quietHoursEnd &&
    prefs.mutedConversationIds.length === 0 &&
    NOTIFICATION_CATEGORY_KEYS.every(
      (key) => prefs.categories[key] === defaults.categories[key],
    )
  );
}

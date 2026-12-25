import type { NotificationCategory } from "@/lib/supabase/database.types";
import type { IncomingCallNotice } from "@/modules/messaging/messaging-schemas";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import type {
  NotificationPreferenceCategoryKey,
  NotificationPreferences,
} from "@/modules/notifications/notification-schemas";
import type {
  EnrichedNotificationItem,
  TransientNotificationItem,
} from "@/modules/notifications/notification-service";

import type {
  WebPushConfigStatus,
  WebPushSubscribeFailureReason,
} from "@/modules/notifications/web-push-service";

export type BrowserNotificationPermission =
  | "default"
  | "granted"
  | "denied"
  | "unsupported";

export interface NotificationActorSummary {
  id: string;
  fullName: string;
  username: string | null;
  avatarUrl: string | null;
}

export interface FeedNotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  linkHref: string | null;
  conversationId: string | null;
  actor: NotificationActorSummary | null;
  isUnread: boolean;
  createdAt: string;
  source: "database" | "unread_conversation" | "live_call";
  dbNotificationId?: string;
}

export interface ActiveNotificationToast {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  linkHref: string | null;
  conversationId: string | null;
  actor: NotificationActorSummary | null;
  createdAt: string;
}

export interface ChatMessageRowNotificationInput {
  id?: string | undefined;
  conversation_id?: string | undefined;
  sender_id?: string | undefined;
  message_type?: string | undefined;
  content?: string | undefined;
  created_at?: string | undefined;
}

export interface NotificationsContextValue {
  prefs: NotificationPreferences;
  /** `prefs` já são as salvas pela pessoa, não as padrão de antes de carregar. */
  prefsHydrated: boolean;
  isLoading: boolean;
  isSyncingPrefs: boolean;
  migrationMissing: boolean;
  permissionGrantMissing: boolean;
  browserPermission: BrowserNotificationPermission;
  webPushSupported: boolean;
  webPushActive: boolean;
  webPushConfigStatus: WebPushConfigStatus;
  webPushLastError: WebPushSubscribeFailureReason | null;
  dbNotifications: EnrichedNotificationItem[];
  unreadConversations: ConversationSummary[];
  conversationTitlesById: Record<string, string>;
  voiceCallAlerts: TransientNotificationItem[];
  visibleItems: FeedNotificationItem[];
  unreadBadgeCount: number;
  toasts: ActiveNotificationToast[];
  updatePrefs: (patch: Partial<NotificationPreferences>) => void;
  setCategoryEnabled: (
    key: NotificationPreferenceCategoryKey,
    enabled: boolean,
  ) => void;
  toggleMuteAll: () => void;
  toggleConversationMute: (conversationId: string) => void;
  isConversationMuted: (conversationId: string | null | undefined) => boolean;
  resetPrefs: () => void;
  requestBrowserPermission: () => Promise<BrowserNotificationPermission>;
  refreshNotifications: () => Promise<void>;
  markItemAsRead: (item: FeedNotificationItem) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  removeNotificationItem: (item: FeedNotificationItem) => Promise<void>;
  clearRead: () => Promise<void>;
  dismissToast: (toastId: string) => void;
  setActiveViewedConversationId: (conversationId: string | null) => void;
  recordIncomingVoiceCall: (notice: IncomingCallNotice) => void;
  markCallSeen: (conversationId: string) => void;
  notifyIncomingMessage: (payload: unknown) => void;
  notifyIncomingMessageFromRow: (row: ChatMessageRowNotificationInput) => void;
}

export const MAX_ACTIVE_TOASTS = 3;
export const TOAST_TTL_MS = 5500;
export const DEDUP_WINDOW_MS = 3500;

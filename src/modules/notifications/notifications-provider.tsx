"use client";

import { resolveAvatarSrc } from "@/modules/profiles/profile-media-service";
import { isAppInFront } from "@/lib/app-visibility";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  emitMessagesChanged,
  emitNotificationsChanged,
  subscribeFriendshipsChanged,
  subscribeMessagesChanged,
  subscribeNotificationsChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import type { IncomingCallNotice } from "@/modules/messaging/messaging-schemas";
import {
  listUserConversations,
  markConversationRead,
  type ConversationSummary,
} from "@/modules/messaging/messaging-service";
import {
  messageNotifyPayloadSchema,
  shouldDeliverNotification,
} from "@/modules/notifications/notification-schemas";
import {
  clearReadNotifications,
  deleteNotification,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  playNotificationChime,
  readLocalTransientAlerts,
  writeLocalTransientAlerts,
  type EnrichedNotificationItem,
  type TransientNotificationItem,
} from "@/modules/notifications/notification-service";
import {
  buildConversationTitlesMap,
  buildIncomingVoiceCallItem,
  buildVisibleNotificationItems,
  markCallAlertsSeen,
} from "@/modules/notifications/provider/notifications-feed-helpers";
import type {
  ActiveNotificationToast,
  BrowserNotificationPermission,
  ChatMessageRowNotificationInput,
  FeedNotificationItem,
  NotificationActorSummary,
  NotificationsContextValue,
} from "@/modules/notifications/provider/notifications-types";
import { useNotificationChannels } from "@/modules/notifications/provider/use-notification-channels";
import { useNotificationPrefs } from "@/modules/notifications/provider/use-notification-prefs";
import { useNotificationToasts } from "@/modules/notifications/provider/use-notification-toasts";
import {
  closeSystemNotification,
  showSystemNotification,
} from "@/modules/notifications/system-notifications";

export type {
  ActiveNotificationToast,
  BrowserNotificationPermission,
  ChatMessageRowNotificationInput,
  FeedNotificationItem,
  NotificationActorSummary,
  NotificationsContextValue,
};

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null,
);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { user, profile, isLoading: isAuthLoading, isConfigured } = useAuth();
  const isOnline = useIsOnline();
  const userId = user?.id ?? null;

  const [webPushResyncTick, setWebPushResyncTick] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [permissionGrantMissing, setPermissionGrantMissing] = useState(false);

  const [dbNotifications, setDbNotifications] = useState<
    EnrichedNotificationItem[]
  >([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [voiceCallAlerts, setVoiceCallAlerts] = useState<
    TransientNotificationItem[]
  >([]);

  const { toasts, pushToast, dismissToast, clearToasts, shouldSkipDuplicateKey } =
    useNotificationToasts();

  const routerRef = useRef(router);
  const userIdRef = useRef(userId);
  const conversationsRef = useRef(conversations);
  const refreshNotificationsRef = useRef<() => Promise<void>>(async () => {});
  const activeViewedConversationIdRef = useRef<string | null>(null);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const handleGuestReset = useCallback(() => {
    setDbNotifications([]);
    setConversations([]);
    setVoiceCallAlerts([]);
    clearToasts();
    setMigrationMissing(false);
    setPermissionGrantMissing(false);
  }, [clearToasts]);

  const handleUserHydrateStart = useCallback((uid: string) => {
    setVoiceCallAlerts(readLocalTransientAlerts(uid));
  }, []);

  const handleWebPushSubscriptionChanged = useCallback(() => {
    setWebPushResyncTick((current) => current + 1);
  }, []);

  const {
    prefs,
    prefsRef,
    prefsHydrated,
    isSyncingPrefs,
    browserPermission,
    webPushSupported,
    webPushActive,
    webPushConfigStatus,
    webPushLastError,
    updatePrefs,
    setCategoryEnabled,
    toggleMuteAll,
    toggleConversationMute,
    isConversationMuted,
    resetPrefs,
    requestBrowserPermission,
  } = useNotificationPrefs({
    user,
    profile,
    userId,
    isAuthLoading,
    isConfigured,
    isOnline,
    webPushResyncTick,
    onGuestReset: handleGuestReset,
    onUserHydrateStart: handleUserHydrateStart,
  });

  const setActiveViewedConversationId = useCallback(
    (conversationId: string | null) => {
      activeViewedConversationIdRef.current = conversationId;
      if (conversationId) {
        closeSystemNotification(`conv:${conversationId}`);
      }
    },
    [],
  );

  const refreshNotifications = useCallback(async () => {
    if (!userId || !isConfigured) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setIsLoading(true);
    try {
      const [notifResult, conversationsData] = await Promise.all([
        listUserNotifications(userId, { limit: 50 }, client),
        listUserConversations(userId, client).catch(() => null),
      ]);

      setDbNotifications(notifResult.items);
      setMigrationMissing(notifResult.migrationMissing);
      setPermissionGrantMissing(notifResult.permissionGrantMissing);
      if (conversationsData) {
        conversationsRef.current = conversationsData;
        setConversations(conversationsData);
      }
    } catch {
      // Falhas transitórias de rede mantêm o estado atual visível.
    } finally {
      setIsLoading(false);
    }
  }, [isConfigured, userId]);

  useEffect(() => {
    refreshNotificationsRef.current = refreshNotifications;
  }, [refreshNotifications]);

  // Carregar lista inicial de notificações + conversas e responder a eventos internos.
  useEffect(() => {
    if (isAuthLoading || !isConfigured || !userId) {
      return;
    }

    void Promise.resolve().then(() => refreshNotifications());

    const unsubNotif = subscribeNotificationsChanged(() => {
      void refreshNotifications();
    });
    const unsubFriends = subscribeFriendshipsChanged(() => {
      void refreshNotifications();
    });
    const unsubMessages = subscribeMessagesChanged(() => {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }
      void listUserConversations(userId, client)
        .then((items) => {
          conversationsRef.current = items;
          setConversations(items);
        })
        .catch(() => undefined);
    });

    return () => {
      unsubNotif();
      unsubFriends();
      unsubMessages();
    };
  }, [isAuthLoading, isConfigured, refreshNotifications, userId]);

  useNotificationChannels({
    userId,
    isConfigured,
    routerRef,
    userIdRef,
    prefsRef,
    refreshNotificationsRef,
    refreshNotifications,
    pushToast,
    shouldSkipDuplicateKey,
    onWebPushSubscriptionChanged: handleWebPushSubscriptionChanged,
  });

  const recordIncomingVoiceCall = useCallback(
    (notice: IncomingCallNotice) => {
      if (!userId) {
        return;
      }

      const delivery = shouldDeliverNotification(
        prefsRef.current,
        "voice_call",
        { conversationId: notice.conversationId },
      );

      if (!delivery.allowFeed) {
        return;
      }

      const item = buildIncomingVoiceCallItem(notice);

      setVoiceCallAlerts((current) => {
        const filtered = current.filter((entry) => entry.id !== item.id);
        const next = [item, ...filtered].slice(0, 15);
        writeLocalTransientAlerts(userId, next);
        return next;
      });

      // No desktop não há push remoto: o aviso do sistema é o único fora da janela.
      if (delivery.allowBrowserPush || isTauriDesktop()) {
        void showSystemNotification(item.title, item.body, item.linkHref, {
          category: "voice_call",
          conversationId: notice.conversationId,
          conversationTitle: notice.conversationTitle,
          isGroup: notice.isGroup,
          tag: `call:${notice.conversationId}`,
          actorId: notice.callerId,
          actorName: notice.callerName,
          actorUsername: notice.callerUsername,
          actorAvatarUrl: notice.callerAvatarUrl ?? null,
          hidePreview: prefsRef.current.hidePushPreview,
        });
      }
    },
    [prefsRef, userId],
  );

  const markCallSeen = useCallback(
    (conversationId: string) => {
      if (!userId) {
        return;
      }
      setVoiceCallAlerts((current) => {
        const next = markCallAlertsSeen(current, conversationId);
        if (next !== current) {
          writeLocalTransientAlerts(userId, next);
        }
        return next;
      });
    },
    [userId],
  );

  const handleIncomingMessageInternal = useCallback(
    (params: {
      conversationId: string;
      senderId: string;
      conversationTitle?: string;
      isGroup?: boolean;
      senderName?: string;
      senderUsername?: string;
      senderAvatarUrl?: string | null;
      preview?: string;
      sentAt?: string;
    }) => {
      if (!userId || params.senderId === userId) {
        return;
      }

      if (
        shouldSkipDuplicateKey(
          `msg:${params.conversationId}:${params.senderId}`,
        )
      ) {
        return;
      }

      const matchedSummary = conversationsRef.current.find(
        (item) => item.conversation.id === params.conversationId,
      );
      const matchedMember = matchedSummary?.members.find(
        (item) => item.member.user_id === params.senderId,
      );

      const senderName =
        params.senderName ||
        matchedMember?.profile.full_name ||
        matchedSummary?.directPeer?.full_name ||
        "Nova mensagem";
      const senderUsername =
        params.senderUsername ||
        matchedMember?.profile.username ||
        matchedSummary?.directPeer?.username ||
        null;
      const senderAvatarUrl =
        params.senderAvatarUrl !== undefined
          ? params.senderAvatarUrl
          : (resolveAvatarSrc(matchedMember?.profile) ??
            resolveAvatarSrc(matchedSummary?.directPeer));
      const isGroup =
        params.isGroup ?? matchedSummary?.conversation.kind === "group";
      const conversationTitle =
        params.conversationTitle || matchedSummary?.displayTitle || senderName;

      const delivery = shouldDeliverNotification(prefsRef.current, "message", {
        conversationId: params.conversationId,
      });

      const isActivelyViewingThread =
        activeViewedConversationIdRef.current === params.conversationId &&
        typeof document !== "undefined" &&
        isAppInFront();

      if (isActivelyViewingThread) {
        return;
      }

      const title = isGroup
        ? `${senderName} em ${conversationTitle}`
        : senderName;
      const body =
        params.preview || "Enviou uma nova mensagem para você no Codit.";
      const linkHref = `/mensagens?c=${encodeURIComponent(params.conversationId)}`;
      const createdAt = params.sentAt || new Date().toISOString();

      if (delivery.allowToast) {
        pushToast({
          id: `msg:${params.conversationId}:${Date.now()}`,
          category: "message",
          title,
          body,
          linkHref,
          conversationId: params.conversationId,
          actor: {
            id: params.senderId,
            fullName: senderName,
            username: senderUsername,
            avatarUrl: senderAvatarUrl ?? null,
          },
          createdAt,
        });
      }

      if (delivery.allowSound) {
        playNotificationChime();
      }

      if (delivery.allowBrowserPush) {
        void showSystemNotification(title, body, linkHref, {
          category: "message",
          conversationId: params.conversationId,
          conversationTitle,
          isGroup: Boolean(isGroup),
          tag: `conv:${params.conversationId}`,
          actorId: params.senderId,
          actorName: senderName,
          actorUsername: senderUsername,
          actorAvatarUrl: senderAvatarUrl ?? null,
          hidePreview: prefsRef.current.hidePushPreview,
        });
      }
    },
    [prefsRef, pushToast, shouldSkipDuplicateKey, userId],
  );

  const notifyIncomingMessage = useCallback(
    (payload: unknown) => {
      const parsed = messageNotifyPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        return;
      }
      handleIncomingMessageInternal({
        conversationId: parsed.data.conversationId,
        senderId: parsed.data.senderId,
        conversationTitle: parsed.data.conversationTitle,
        isGroup: parsed.data.isGroup,
        senderName: parsed.data.senderName,
        senderUsername: parsed.data.senderUsername,
        senderAvatarUrl: parsed.data.senderAvatarUrl ?? null,
        preview: parsed.data.preview,
        sentAt: parsed.data.sentAt,
      });
    },
    [handleIncomingMessageInternal],
  );

  const notifyIncomingMessageFromRow = useCallback(
    (row: ChatMessageRowNotificationInput) => {
      if (
        !row.conversation_id ||
        !row.sender_id ||
        row.message_type === "system"
      ) {
        return;
      }
      handleIncomingMessageInternal({
        conversationId: row.conversation_id,
        senderId: row.sender_id,
        preview: row.content ? row.content.slice(0, 140) : undefined,
        sentAt: row.created_at,
      });
    },
    [handleIncomingMessageInternal],
  );

  const unreadConversations = useMemo(
    () => conversations.filter((item) => item.unreadCount > 0),
    [conversations],
  );

  const conversationTitlesById = useMemo(
    () => buildConversationTitlesMap(conversations),
    [conversations],
  );

  const visibleItems = useMemo<FeedNotificationItem[]>(
    () =>
      buildVisibleNotificationItems({
        prefs,
        dbNotifications,
        unreadConversations,
        voiceCallAlerts,
      }),
    [dbNotifications, prefs, unreadConversations, voiceCallAlerts],
  );

  const unreadBadgeCount = useMemo(
    () => visibleItems.filter((item) => item.isUnread).length,
    [visibleItems],
  );

  const markItemAsRead = useCallback(
    async (item: FeedNotificationItem) => {
      if (!userId) {
        return;
      }

      if (item.source === "live_call") {
        setVoiceCallAlerts((current) => {
          const next = current.map((entry) =>
            entry.id === item.id ? { ...entry, isUnread: false } : entry,
          );
          writeLocalTransientAlerts(userId, next);
          return next;
        });
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      if (item.source === "unread_conversation" && item.conversationId) {
        await markConversationRead(userId, item.conversationId, client).catch(
          () => false,
        );
        emitMessagesChanged();
        return;
      }

      if (item.source === "database" && item.dbNotificationId) {
        const readAt = new Date().toISOString();
        setDbNotifications((current) =>
          current.map((entry) =>
            entry.notification.id === item.dbNotificationId
              ? {
                  ...entry,
                  notification: { ...entry.notification, read_at: readAt },
                }
              : entry,
          ),
        );
        await markNotificationRead(userId, item.dbNotificationId, client).catch(
          () => false,
        );
      }
    },
    [userId],
  );

  const markAllAsRead = useCallback(async () => {
    if (!userId) {
      return;
    }

    const nowIso = new Date().toISOString();
    setDbNotifications((current) =>
      current.map((entry) =>
        entry.notification.read_at
          ? entry
          : { ...entry, notification: { ...entry.notification, read_at: nowIso } },
      ),
    );
    setVoiceCallAlerts((current) => {
      const next = current.map((entry) => ({ ...entry, isUnread: false }));
      writeLocalTransientAlerts(userId, next);
      return next;
    });

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    await Promise.allSettled([
      markAllNotificationsRead(userId, client),
      ...unreadConversations.map((summary) =>
        markConversationRead(userId, summary.conversation.id, client),
      ),
    ]);

    if (unreadConversations.length > 0) {
      emitMessagesChanged();
    }
    emitNotificationsChanged();
  }, [unreadConversations, userId]);

  const removeNotificationItem = useCallback(
    async (item: FeedNotificationItem) => {
      if (!userId) {
        return;
      }

      if (item.source === "live_call") {
        setVoiceCallAlerts((current) => {
          const next = current.filter((entry) => entry.id !== item.id);
          writeLocalTransientAlerts(userId, next);
          return next;
        });
        return;
      }

      if (item.source === "database" && item.dbNotificationId) {
        setDbNotifications((current) =>
          current.filter(
            (entry) => entry.notification.id !== item.dbNotificationId,
          ),
        );
        const client = getSupabaseClient();
        if (client) {
          await deleteNotification(userId, item.dbNotificationId, client).catch(
            () => false,
          );
        }
      }
    },
    [userId],
  );

  const clearRead = useCallback(async () => {
    if (!userId) {
      return;
    }

    setDbNotifications((current) =>
      current.filter((entry) => entry.notification.read_at === null),
    );
    setVoiceCallAlerts((current) => {
      const next = current.filter((entry) => entry.isUnread);
      writeLocalTransientAlerts(userId, next);
      return next;
    });

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    await clearReadNotifications(userId, client).catch(() => 0);
  }, [userId]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      prefs,
      prefsHydrated,
      isLoading,
      isSyncingPrefs,
      migrationMissing,
      permissionGrantMissing,
      browserPermission,
      webPushSupported,
      webPushActive,
      webPushConfigStatus,
      webPushLastError,
      dbNotifications,
      unreadConversations,
      conversationTitlesById,
      voiceCallAlerts,
      visibleItems,
      unreadBadgeCount,
      toasts,
      updatePrefs,
      setCategoryEnabled,
      toggleMuteAll,
      toggleConversationMute,
      isConversationMuted,
      resetPrefs,
      requestBrowserPermission,
      refreshNotifications,
      markItemAsRead,
      markAllAsRead,
      removeNotificationItem,
      clearRead,
      dismissToast,
      setActiveViewedConversationId,
      recordIncomingVoiceCall,
      markCallSeen,
      notifyIncomingMessage,
      notifyIncomingMessageFromRow,
    }),
    [
      browserPermission,
      clearRead,
      conversationTitlesById,
      dbNotifications,
      dismissToast,
      isConversationMuted,
      isLoading,
      isSyncingPrefs,
      markAllAsRead,
      markCallSeen,
      markItemAsRead,
      migrationMissing,
      notifyIncomingMessage,
      notifyIncomingMessageFromRow,
      permissionGrantMissing,
      prefs,
      prefsHydrated,
      recordIncomingVoiceCall,
      refreshNotifications,
      removeNotificationItem,
      requestBrowserPermission,
      resetPrefs,
      setActiveViewedConversationId,
      setCategoryEnabled,
      toasts,
      toggleConversationMute,
      toggleMuteAll,
      unreadBadgeCount,
      unreadConversations,
      updatePrefs,
      visibleItems,
      voiceCallAlerts,
      webPushActive,
      webPushConfigStatus,
      webPushLastError,
      webPushSupported,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error(
      "useNotifications precisa ser usado dentro de NotificationsProvider.",
    );
  }
  return context;
}

export function useNotificationsOptional(): NotificationsContextValue | null {
  return useContext(NotificationsContext);
}

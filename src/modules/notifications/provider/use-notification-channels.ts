"use client";

import { useEffect, type MutableRefObject } from "react";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  consumeNativePendingNavigationHref,
  dismissNativeNotificationTag,
  type NativeReplyEventDetail,
} from "@/lib/codit-native-bridge";
import {
  emitFriendshipsChanged,
  emitMessagesChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type { NotificationRow } from "@/lib/supabase/database.types";
import {
  markConversationRead,
  sendConversationMessage,
} from "@/modules/messaging/messaging-service";
import {
  shouldDeliverNotification,
  type NotificationPreferences,
} from "@/modules/notifications/notification-schemas";
import { playNotificationChime } from "@/modules/notifications/notification-service";
import { ANDROID_HIGH_PRIORITY_CHANNEL_ID } from "@/modules/notifications/push-notification-service";
import {
  isSafeNotificationHref,
  showSystemNotification,
} from "@/modules/notifications/system-notifications";
import { extractConversationIdFromLink } from "@/modules/notifications/provider/notifications-feed-helpers";
import type { ActiveNotificationToast } from "@/modules/notifications/provider/notifications-types";

interface UseNotificationChannelsParams {
  userId: string | null;
  isConfigured: boolean;
  routerRef: MutableRefObject<AppRouterInstance>;
  userIdRef: MutableRefObject<string | null>;
  prefsRef: MutableRefObject<NotificationPreferences>;
  refreshNotificationsRef: MutableRefObject<() => Promise<void>>;
  refreshNotifications: () => Promise<void>;
  pushToast: (toast: ActiveNotificationToast) => void;
  shouldSkipDuplicateKey: (key: string) => boolean;
  onWebPushSubscriptionChanged: () => void;
}

export function useNotificationChannels({
  userId,
  isConfigured,
  routerRef,
  userIdRef,
  prefsRef,
  refreshNotificationsRef,
  refreshNotifications,
  pushToast,
  shouldSkipDuplicateKey,
  onWebPushSubscriptionChanged,
}: UseNotificationChannelsParams): void {
  // Cria o canal Android de alta importância no boot e abre rotas ao tocar nos avisos.
  useEffect(() => {
    let disposed = false;
    const cleanups: Array<() => void> = [];
    const openHref = (href: unknown) => {
      if (isSafeNotificationHref(href)) {
        routerRef.current.push(href);
      }
    };

    const pendingLaunchHref = consumeNativePendingNavigationHref();
    if (pendingLaunchHref) {
      openHref(pendingLaunchHref);
    }

    const onNativeNavigate = (event: Event) => {
      const detail = (event as CustomEvent<{ linkHref?: string }>).detail;
      openHref(detail?.linkHref);
    };
    const onNativeReplySent = (event: Event) => {
      const detail = (event as CustomEvent<NativeReplyEventDetail>).detail;
      const convId = detail?.conversationId?.trim();
      if (convId) {
        dismissNativeNotificationTag(`conv:${convId}`);
      }
      emitMessagesChanged();
      void refreshNotificationsRef.current();
    };
    const onNativeNotificationReply = (event: Event) => {
      const detail = (event as CustomEvent<NativeReplyEventDetail>).detail;
      const convId = detail?.conversationId?.trim();
      const content = detail?.content?.trim();
      const activeUserId = userIdRef.current;
      const client = getSupabaseClient();
      if (!convId || !content || !activeUserId || !client) {
        return;
      }
      void sendConversationMessage(activeUserId, convId, content, client)
        .then(async () => {
          await markConversationRead(activeUserId, convId, client).catch(
            () => false,
          );
          dismissNativeNotificationTag(`conv:${convId}`);
          emitMessagesChanged();
          void refreshNotificationsRef.current();
        })
        .catch(() => undefined);
    };

    window.addEventListener("codit:native-navigate", onNativeNavigate);
    window.addEventListener("codit:native-reply-sent", onNativeReplySent);
    window.addEventListener(
      "codit:native-notification-reply",
      onNativeNotificationReply,
    );

    const onServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; linkHref?: string }
        | null
        | undefined;
      if (!data || typeof data !== "object") {
        return;
      }
      if (data.type === "codit:notification-navigate") {
        openHref(data.linkHref);
      } else if (data.type === "codit:web-push-subscription-changed") {
        onWebPushSubscriptionChanged();
      }
    };
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener(
        "message",
        onServiceWorkerMessage,
      );
      cleanups.push(() => {
        navigator.serviceWorker.removeEventListener(
          "message",
          onServiceWorkerMessage,
        );
      });
    }

    cleanups.push(() => {
      window.removeEventListener("codit:native-navigate", onNativeNavigate);
      window.removeEventListener("codit:native-reply-sent", onNativeReplySent);
      window.removeEventListener(
        "codit:native-notification-reply",
        onNativeNotificationReply,
      );
    });

    void import("@tauri-apps/plugin-notification")
      .then(({ onAction }) =>
        onAction((event) => openHref(event.notification?.extra?.linkHref)),
      )
      .then((unlisten) => {
        if (disposed) void unlisten.unregister();
        else cleanups.push(() => void unlisten.unregister());
      })
      .catch(() => undefined);

    void import("@capacitor/core")
      .then(async ({ Capacitor }) => {
        if (
          !Capacitor.isNativePlatform() ||
          Capacitor.getPlatform() !== "android"
        ) {
          return;
        }
        const [{ PushNotifications }, { LocalNotifications }] =
          await Promise.all([
            import("@capacitor/push-notifications"),
            import("@capacitor/local-notifications"),
          ]);

        await PushNotifications.createChannel({
          id: ANDROID_HIGH_PRIORITY_CHANNEL_ID,
          name: "Mensagens e alertas urgentes",
          description:
            "Mensagens diretas, chamadas de voz e atividades sociais do Codit.",
          importance: 4,
          visibility: 1,
          vibration: true,
          lights: true,
          lightColor: "#8B6BFF",
        }).catch(() => undefined);

        const [pushListener, localListener] = await Promise.all([
          PushNotifications.addListener(
            "pushNotificationActionPerformed",
            (event) => openHref(event.notification.data?.linkHref),
          ),
          LocalNotifications.addListener(
            "localNotificationActionPerformed",
            (event) => openHref(event.notification.extra?.linkHref),
          ),
        ]);

        if (disposed) {
          await pushListener.remove();
          await localListener.remove();
        } else {
          cleanups.push(() => void pushListener.remove());
          cleanups.push(() => void localListener.remove());
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [onWebPushSubscriptionChanged, refreshNotificationsRef, routerRef, userIdRef]);

  // Canal dedicado `codit:notifications:{userId}` para eventos em tempo real de `public.notifications`.
  useEffect(() => {
    if (!userId || !isConfigured) {
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    const buildChannel = () => client
      .channel(`codit:notifications:${userId}`, {
        config: { private: true },
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        (payload) => {
          void refreshNotifications();

          if (payload.eventType === "DELETE") {
            return;
          }

          const rawRow = payload.new as Partial<NotificationRow> | null;
          if (!rawRow || !rawRow.id || !rawRow.category || !rawRow.title) {
            return;
          }

          if (
            rawRow.category === "friend_request" ||
            rawRow.category === "friend_accepted"
          ) {
            emitFriendshipsChanged();
          }

          if (rawRow.read_at) {
            return;
          }

          const createdMs = rawRow.created_at
            ? Date.parse(rawRow.created_at)
            : Date.now();
          if (!Number.isNaN(createdMs) && Date.now() - createdMs > 25_000) {
            return;
          }

          if (
            shouldSkipDuplicateKey(
              `db:${rawRow.id}:${rawRow.created_at ?? ""}`,
            )
          ) {
            return;
          }

          const convId = extractConversationIdFromLink(rawRow.link_href);
          const delivery = shouldDeliverNotification(
            prefsRef.current,
            rawRow.category,
            { conversationId: convId },
          );

          if (delivery.allowToast) {
            pushToast({
              id: `db:${rawRow.id}`,
              category: rawRow.category,
              title: rawRow.title,
              body: rawRow.body ?? null,
              linkHref: rawRow.link_href ?? null,
              conversationId: convId,
              actor: null,
              createdAt: rawRow.created_at ?? new Date().toISOString(),
            });
          }

          if (delivery.allowSound) {
            playNotificationChime();
          }

          if (delivery.allowBrowserPush) {
            void showSystemNotification(
              rawRow.title,
              rawRow.body ?? null,
              rawRow.link_href ?? null,
              {
                category: rawRow.category,
                conversationId: convId,
                tag: rawRow.entity_key ?? `notif:${rawRow.id}`,
                actorId: rawRow.actor_id ?? null,
                hidePreview: prefsRef.current.hidePushPreview,
              },
            );
          }
        },
      );
    const closeChannel = openResilientChannel(client, buildChannel, {
      onResume: () => void refreshNotifications(),
    });

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshNotifications();
      }
    };
    const onOnline = () => {
      void refreshNotifications();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      closeChannel();
    };
  }, [
    isConfigured,
    prefsRef,
    pushToast,
    refreshNotifications,
    shouldSkipDuplicateKey,
    userId,
  ]);
}

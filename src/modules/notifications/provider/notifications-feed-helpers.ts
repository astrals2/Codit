import type { IncomingCallNotice } from "@/modules/messaging/messaging-schemas";
import { resolveAvatarSrc } from "@/modules/profiles/profile-media-service";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import {
  shouldDeliverNotification,
  type NotificationPreferences,
} from "@/modules/notifications/notification-schemas";
import type {
  EnrichedNotificationItem,
  TransientNotificationItem,
} from "@/modules/notifications/notification-service";
import type { FeedNotificationItem } from "@/modules/notifications/provider/notifications-types";

export function extractConversationIdFromLink(
  linkHref: string | null | undefined,
): string | null {
  if (!linkHref) {
    return null;
  }
  const match = linkHref.match(/[?&]c=([^&]+)/);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function buildConversationTitlesMap(
  conversations: ReadonlyArray<ConversationSummary>,
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of conversations) {
    map[item.conversation.id] = item.displayTitle;
  }
  return map;
}

export function buildIncomingVoiceCallItem(
  notice: IncomingCallNotice,
): TransientNotificationItem {
  return {
    id: `call:${notice.conversationId}:${Date.parse(notice.sentAt) || Date.now()}`,
    category: "voice_call",
    title: notice.isGroup
      ? `Ligação no grupo ${notice.conversationTitle}`
      : `${notice.callerName} está chamando por voz`,
    body: `Por @${notice.callerUsername} · voz e compartilhamento de tela`,
    linkHref: `/mensagens?c=${encodeURIComponent(notice.conversationId)}`,
    conversationId: notice.conversationId,
    actor: {
      id: notice.callerId,
      fullName: notice.callerName,
      username: notice.callerUsername,
      avatarUrl: notice.callerAvatarUrl ?? null,
    },
    isUnread: true,
    createdAt: notice.sentAt,
    source: "live_call",
  };
}

/** Quem atendeu ou recusou já viu a chamada: ela deixa de contar como não lida. */
export function markCallAlertsSeen(
  alerts: TransientNotificationItem[],
  conversationId: string,
): TransientNotificationItem[] {
  const isPending = (item: TransientNotificationItem) =>
    item.isUnread && item.conversationId === conversationId;
  return alerts.some(isPending)
    ? alerts.map((item) =>
        isPending(item) ? { ...item, isUnread: false } : item,
      )
    : alerts;
}

export function buildVisibleNotificationItems(params: {
  prefs: NotificationPreferences;
  dbNotifications: ReadonlyArray<EnrichedNotificationItem>;
  unreadConversations: ReadonlyArray<ConversationSummary>;
  voiceCallAlerts: ReadonlyArray<TransientNotificationItem>;
}): FeedNotificationItem[] {
  const { prefs, dbNotifications, unreadConversations, voiceCallAlerts } =
    params;
  const merged: FeedNotificationItem[] = [];

  for (const entry of dbNotifications) {
    const convId = extractConversationIdFromLink(entry.notification.link_href);
    const delivery = shouldDeliverNotification(
      prefs,
      entry.notification.category,
      { conversationId: convId },
    );
    if (!delivery.allowFeed) {
      continue;
    }

    merged.push({
      id: `db:${entry.notification.id}`,
      category: entry.notification.category,
      title: entry.notification.title,
      body: entry.notification.body,
      linkHref: entry.notification.link_href,
      conversationId: convId,
      actor: entry.actor
        ? {
            id: entry.actor.id,
            fullName: entry.actor.full_name,
            username: entry.actor.username,
            avatarUrl: resolveAvatarSrc(entry.actor),
          }
        : null,
      isUnread: entry.notification.read_at === null,
      createdAt: entry.notification.created_at,
      source: "database",
      dbNotificationId: entry.notification.id,
    });
  }

  for (const summary of unreadConversations) {
    const delivery = shouldDeliverNotification(prefs, "message", {
      conversationId: summary.conversation.id,
    });
    if (!delivery.allowFeed) {
      continue;
    }

    const peer = summary.directPeer;
    merged.push({
      id: `conv:${summary.conversation.id}`,
      category: "message",
      title:
        summary.unreadCount > 1
          ? `${summary.unreadCount} mensagens não lidas em ${summary.displayTitle}`
          : `Nova mensagem em ${summary.displayTitle}`,
      body:
        summary.conversation.last_message_preview ||
        "Toque para abrir a conversa.",
      linkHref: `/mensagens?c=${encodeURIComponent(summary.conversation.id)}`,
      conversationId: summary.conversation.id,
      actor: peer
        ? {
            id: peer.id,
            fullName: peer.full_name,
            username: peer.username,
            avatarUrl: resolveAvatarSrc(peer),
          }
        : null,
      isUnread: true,
      createdAt:
        summary.conversation.last_message_at ??
        summary.conversation.updated_at,
      source: "unread_conversation",
    });
  }

  for (const alert of voiceCallAlerts) {
    const delivery = shouldDeliverNotification(prefs, alert.category, {
      conversationId: alert.conversationId,
    });
    if (!delivery.allowFeed) {
      continue;
    }
    merged.push({
      id: alert.id,
      category: alert.category,
      title: alert.title,
      body: alert.body,
      linkHref: alert.linkHref,
      conversationId: alert.conversationId,
      actor: alert.actor,
      isUnread: alert.isUnread,
      createdAt: alert.createdAt,
      source: "live_call",
    });
  }

  merged.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return merged;
}

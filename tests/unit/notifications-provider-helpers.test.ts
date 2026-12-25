import { describe, expect, it } from "vitest";
import { createDefaultNotificationPreferences } from "@/modules/notifications/notification-schemas";
import {
  buildConversationTitlesMap,
  buildIncomingVoiceCallItem,
  buildVisibleNotificationItems,
  extractConversationIdFromLink,
  markCallAlertsSeen,
} from "@/modules/notifications/provider/notifications-feed-helpers";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import type { EnrichedNotificationItem } from "@/modules/notifications/notification-service";

describe("notifications provider feed helpers", () => {
  it("extracts and decodes conversation id from notification links", () => {
    expect(extractConversationIdFromLink("/mensagens?c=conv-123&tab=1")).toBe(
      "conv-123",
    );
    expect(extractConversationIdFromLink("/mensagens?foo=1&c=a%20b")).toBe(
      "a b",
    );
    expect(extractConversationIdFromLink("/trilhas")).toBeNull();
    expect(extractConversationIdFromLink(null)).toBeNull();
  });

  it("builds incoming voice call item for DM and group", () => {
    const dmItem = buildIncomingVoiceCallItem({
      conversationId: "conv-1",
      conversationTitle: "Maria",
      isGroup: false,
      callerId: "u-1",
      callerName: "Maria",
      callerUsername: "maria",
      callerAvatarUrl: null,
      sentAt: "2026-12-03T12:00:00.000Z",
    });
    expect(dmItem.title).toContain("Maria");
    expect(dmItem.linkHref).toBe("/mensagens?c=conv-1");
    expect(dmItem.source).toBe("live_call");

    const groupItem = buildIncomingVoiceCallItem({
      conversationId: "conv-2",
      conversationTitle: "Estudos JS",
      isGroup: true,
      callerId: "u-1",
      callerName: "Maria",
      callerUsername: "maria",
      callerAvatarUrl: null,
      sentAt: "2026-12-03T12:00:00.000Z",
    });
    expect(groupItem.title).toContain("Estudos JS");
  });

  it("marca como vista só a chamada da conversa em que a pessoa atendeu", () => {
    const alert = (conversationId: string) =>
      buildIncomingVoiceCallItem({
        conversationId,
        conversationTitle: "Maria",
        isGroup: false,
        callerId: "u-1",
        callerName: "Maria",
        callerUsername: "maria",
        callerAvatarUrl: null,
        sentAt: "2026-12-03T12:00:00.000Z",
      });
    const alerts = [alert("conv-1"), alert("conv-2")];
    const seen = markCallAlertsSeen(alerts, "conv-1");
    expect(seen.map((item) => item.isUnread)).toEqual([false, true]);
    // Nada mudou: a mesma lista evita gravar e desenhar de novo.
    expect(markCallAlertsSeen(seen, "conv-1")).toBe(seen);
  });

  it("merges and sorts db, unread conversation, and live call items respecting mute prefs", () => {
    const prefs = createDefaultNotificationPreferences();
    const dbItem: EnrichedNotificationItem = {
      notification: {
        id: "n-1",
        recipient_id: "u-me",
        actor_id: null,
        category: "friend_request",
        title: "Novo pedido",
        body: "Ana quer ser sua amiga",
        link_href: "/comunidade",
        entity_key: null,
        read_at: null,
        created_at: "2026-12-03T10:00:00.000Z",
      },
      actor: null,
    };

    const unreadConv = {
      conversation: {
        id: "conv-9",
        kind: "direct",
        last_message_preview: "Oi!",
        last_message_at: "2026-12-03T11:00:00.000Z",
        updated_at: "2026-12-03T11:00:00.000Z",
      },
      displayTitle: "Lucas",
      unreadCount: 2,
      directPeer: null,
      members: [],
      canSendMessages: true,
    } as unknown as ConversationSummary;

    const callAlert = buildIncomingVoiceCallItem({
      conversationId: "conv-call",
      conversationTitle: "Grupo",
      isGroup: true,
      callerId: "u-2",
      callerName: "Bia",
      callerUsername: "bia",
      callerAvatarUrl: null,
      sentAt: "2026-12-03T12:00:00.000Z",
    });

    const visible = buildVisibleNotificationItems({
      prefs,
      dbNotifications: [dbItem],
      unreadConversations: [unreadConv],
      voiceCallAlerts: [callAlert],
    });

    expect(visible.map((i) => i.source)).toEqual([
      "live_call",
      "unread_conversation",
      "database",
    ]);
    expect(visible[1]?.title).toContain("2 mensagens não lidas");
    expect(buildConversationTitlesMap([unreadConv])).toEqual({
      "conv-9": "Lucas",
    });
  });
});

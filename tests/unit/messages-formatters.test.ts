import { describe, expect, it } from "vitest";
import {
  filterConversationsList,
  formatDateSeparatorLabel,
  formatInboxTimestamp,
  formatLastSeenLabel,
  formatShortTime,
  getDayKey,
  getFirstName,
  mergeLatestMessagePage,
} from "@/components/messaging/workspace/messages-formatters";
import type {
  ChatMessageItem,
  ConversationSummary,
} from "@/modules/messaging/messaging-service";

describe("messages workspace formatters", () => {
  it("formats short time and day keys safely", () => {
    expect(formatShortTime(null)).toBe("");
    expect(formatShortTime("invalid")).toBe("");
    expect(formatShortTime("2026-12-03T15:30:00.000Z")).toMatch(/^\d{2}:\d{2}$/);
    expect(getDayKey("invalid")).toBe("");
    expect(getDayKey("2026-12-03T15:30:00.000Z")).toMatch(/^\d{4}-\d{1,2}-\d{1,2}$/);
  });

  it("formats inbox timestamps and date separators for today and recent times", () => {
    const nowIso = new Date().toISOString();
    expect(formatInboxTimestamp(nowIso)).toBe("agora");
    expect(formatDateSeparatorLabel(nowIso)).toBe("Hoje");
    expect(formatLastSeenLabel(nowIso)).toBe("Ativo agora");
    expect(formatLastSeenLabel(null)).toBeNull();
  });

  it("extracts first name with username fallback", () => {
    expect(getFirstName("Ana Paula Silva", "anapaula")).toBe("Ana");
    expect(getFirstName("", "anapaula")).toBe("@anapaula");
    expect(getFirstName(null)).toBe("Amigo");
  });

  it("filters conversations by inbox tab and query", () => {
    const items = [
      {
        conversation: { id: "c1", kind: "direct" },
        displayTitle: "Lucas Mendes",
        unreadCount: 2,
        members: [
          { profile: { username: "lucas", full_name: "Lucas Mendes" } },
        ],
      },
      {
        conversation: { id: "c2", kind: "group" },
        displayTitle: "Grupo React",
        unreadCount: 0,
        members: [
          { profile: { username: "bia", full_name: "Beatriz" } },
        ],
      },
    ] as unknown as ConversationSummary[];

    expect(filterConversationsList(items, "all", "")).toHaveLength(2);
    expect(filterConversationsList(items, "unread", "").map((i) => i.conversation.id)).toEqual(["c1"]);
    expect(filterConversationsList(items, "groups", "").map((i) => i.conversation.id)).toEqual(["c2"]);
    expect(filterConversationsList(items, "all", "@bia").map((i) => i.conversation.id)).toEqual(["c2"]);
  });
});

describe("mergeLatestMessagePage", () => {
  const item = (id: string, createdAt: string, content = id) =>
    ({
      message: { id, created_at: createdAt, content },
      sender: null,
    }) as unknown as ChatMessageItem;

  it("usa a página recente inteira quando a conversa cabe numa página", () => {
    const current = [item("a", "2026-12-01T10:00:00Z")];
    const latest = [item("a", "2026-12-01T10:00:00Z"), item("b", "2026-12-01T10:01:00Z")];
    expect(mergeLatestMessagePage(current, latest, 50)).toBe(latest);
  });

  it("preserva páginas antigas já carregadas e aplica edições da página recente", () => {
    const current = [
      item("old1", "2026-12-01T09:00:00Z"),
      item("old2", "2026-12-01T09:30:00Z"),
      item("p1", "2026-12-01T10:00:00Z", "antes"),
      item("p2", "2026-12-01T10:01:00Z"),
    ];
    const latest = [
      item("p1", "2026-12-01T10:00:00Z", "editada"),
      item("p3", "2026-12-01T10:02:00Z"),
    ];
    const merged = mergeLatestMessagePage(current, latest, 2);
    expect(merged.map((m) => m.message.id)).toEqual(["old1", "old2", "p1", "p3"]);
    expect((merged[2]!.message as { content: string }).content).toBe("editada");
  });

  it("não deixa buraco no histórico quando chegou mais de uma página enquanto estava fora", () => {
    const current = [item("old1", "2026-12-01T09:00:00Z"), item("old2", "2026-12-01T09:30:00Z")];
    const latest = [item("n8", "2026-12-01T12:00:00Z"), item("n9", "2026-12-01T12:01:00Z")];
    expect(mergeLatestMessagePage(current, latest, 2)).toBe(latest);
  });
});

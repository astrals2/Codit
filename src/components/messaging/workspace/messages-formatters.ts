import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";
import type {
  ChatMessageItem,
  ConversationSummary,
} from "@/modules/messaging/messaging-service";

export type InboxFilter = "all" | "unread" | "groups";

export const QUICK_EMOJIS = [
  "❤️",
  "🔥",
  "👏",
  "😂",
  "🚀",
  "👀",
  "💜",
  "✅",
] as const;

export const MESSAGE_PAGE_SIZE = 50;

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  return new Intl.DateTimeFormat(readScreenLocale(), {
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function formatInboxTimestamp(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }

  const now = new Date();
  const target = new Date(timestamp);
  const diffMs = now.getTime() - timestamp;

  if (diffMs >= 0 && diffMs < 60_000) {
    return translateForScreen("date.now");
  }

  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  ).getTime();

  if (startOfTarget === startOfToday) {
    return formatShortTime(iso);
  }
  if (startOfToday - startOfTarget === 86_400_000) {
    return translateForScreen("date.yesterdayInline");
  }

  return new Intl.DateTimeFormat(readScreenLocale(), {
    day: "2-digit",
    month: "2-digit",
  }).format(target);
}

export function formatDateSeparatorLabel(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }

  const now = new Date();
  const target = new Date(timestamp);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  ).getTime();

  if (startOfTarget === startOfToday) {
    return translateForScreen("date.today");
  }
  if (startOfToday - startOfTarget === 86_400_000) {
    return translateForScreen("date.yesterday");
  }

  return new Intl.DateTimeFormat(readScreenLocale(), {
    day: "2-digit",
    month: "short",
    year: target.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(target);
}

export function getDayKey(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function getFirstName(
  fullName: string | null | undefined,
  username?: string,
): string {
  const cleaned = fullName?.trim();
  if (cleaned) {
    return cleaned.split(/\s+/)[0] ?? cleaned;
  }
  return username ? `@${username}` : translateForScreen("messages.friend");
}

export function formatLastSeenLabel(
  iso: string | null | undefined,
): string | null {
  if (!iso) {
    return null;
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return null;
  }
  const diffMs = Date.now() - timestamp;
  if (diffMs < 120_000) {
    return translateForScreen("messages.activeNow");
  }
  return translateForScreen("messages.lastSeen", { when: formatInboxTimestamp(iso) });
}

export function filterConversationsList(
  conversations: ReadonlyArray<ConversationSummary>,
  inboxFilter: InboxFilter,
  conversationFilter: string,
): ConversationSummary[] {
  const query = conversationFilter.trim().toLowerCase().replace(/^@+/, "");

  return conversations.filter((item) => {
    if (inboxFilter === "unread" && item.unreadCount === 0) {
      return false;
    }
    if (inboxFilter === "groups" && item.conversation.kind !== "group") {
      return false;
    }
    if (!query) {
      return true;
    }
    if (item.displayTitle.toLowerCase().includes(query)) {
      return true;
    }
    return item.members.some(
      ({ profile: memberProfile }) =>
        memberProfile.username.toLowerCase().includes(query) ||
        memberProfile.full_name.toLowerCase().includes(query),
    );
  });
}

/**
 * Mescla a página mais recente (ordem crescente) com as mensagens já exibidas,
 * preservando as páginas antigas carregadas pelo scroll. Mensagens dentro da
 * janela da página recente são substituídas por ela (edições/remoções valem).
 */
export function mergeLatestMessagePage(
  current: ChatMessageItem[],
  latest: ChatMessageItem[],
  pageSize: number,
): ChatMessageItem[] {
  if (latest.length < pageSize || current.length === 0) {
    return latest;
  }
  const boundary = latest[0]!.message;
  const latestIds = new Set(latest.map((item) => item.message.id));
  // Sem nenhuma em comum, há mensagens entre as duas partes: recomeça da página recente.
  if (!current.some((item) => latestIds.has(item.message.id))) {
    return latest;
  }
  const older = current.filter((item) => {
    if (latestIds.has(item.message.id)) {
      return false;
    }
    const createdAt = item.message.created_at;
    return (
      createdAt < boundary.created_at ||
      (createdAt === boundary.created_at && item.message.id < boundary.id)
    );
  });
  return older.length > 0 ? [...older, ...latest] : latest;
}

/** Anexa a citação à mensagem recém-enviada, sem esperar o recarregamento. */
export function withReplyPreview(
  created: ChatMessageItem,
  replyTo: ChatMessageItem | null,
): ChatMessageItem {
  if (!replyTo) {
    return created;
  }
  return {
    ...created,
    replyTo: {
      id: replyTo.message.id,
      senderId: replyTo.message.sender_id,
      senderName: replyTo.sender?.full_name ?? null,
      content: replyTo.message.content,
      messageType: replyTo.message.message_type,
      isDeleted: false,
    },
  };
}

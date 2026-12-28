"use client";

import { useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import type {
  ChatMessageItem,
  ConversationSummary,
} from "@/modules/messaging/messaging-service";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

interface ForwardMessageModalProps {
  item: ChatMessageItem | null;
  conversations: readonly ConversationSummary[];
  currentConversationId: string | null;
  sending: boolean;
  onForward: (conversationId: string) => void;
  onClose: () => void;
  /** Abre sem mensagem (pedido de ajuda da lição). Padrão: `item !== null`. */
  open?: boolean;
  title?: string;
  previewText?: string;
  emptyText?: string;
}

function conversationLabel(summary: ConversationSummary): string {
  if (summary.conversation.kind === "group") {
    return summary.conversation.title ?? translateForScreen("notificationsBell.group");
  }
  return (
    summary.directPeer?.full_name ||
    (summary.directPeer ? `@${summary.directPeer.username}` : translateForScreen("chat.saved.conversation"))
  );
}

/** Escolhe a conversa de destino para encaminhar uma mensagem de texto ou código. */
export function ForwardMessageModal({
  item,
  conversations,
  currentConversationId,
  sending,
  onForward,
  onClose,
  open: openProp,
  title,
  previewText,
  emptyText,
}: ForwardMessageModalProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const open = openProp ?? item !== null;

  useDialogA11y({ open, containerRef, initialFocusRef: inputRef, onClose });

  const targets = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return conversations
      .filter(
        (summary) =>
          summary.canSendMessages &&
          summary.conversation.id !== currentConversationId,
      )
      .filter((summary) =>
        query ? conversationLabel(summary).toLowerCase().includes(query) : true,
      )
      .slice(0, 30);
  }, [conversations, currentConversationId, filter]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/55 px-4 pb-4 sm:items-center sm:pb-0"
      onClick={(event) => {
        if (event.target === event.currentTarget && !sending) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="codit-forward-title"
        className="w-full max-w-md overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg"
      >
        <div className="space-y-2 border-b border-[var(--border-subtle)] p-3">
          <h2
            id="codit-forward-title"
            className="text-sm font-semibold text-[var(--text-primary)]"
          >
            {title ?? t("forwardMessage.forwardMessage")}
          </h2>
          <p className="line-clamp-2 text-xs text-[var(--text-secondary)]">
            {previewText ?? item?.message.content ?? ""}
          </p>
          <label htmlFor="codit-forward-filter" className="sr-only">
            {t("forwardMessage.searchConversation")}
          </label>
          <input
            ref={inputRef}
            id="codit-forward-filter"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={t("forwardMessage.searchConversation")}
            className="min-h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
        </div>
        <ul aria-label={t("forwardMessage.conversations")} className="max-h-72 overflow-y-auto p-1">
          {targets.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
              {emptyText ?? t("forwardMessage.noConversationsAvailable")}
            </li>
          ) : (
            targets.map((summary) => (
              <li key={summary.conversation.id}>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => onForward(summary.conversation.id)}
                  className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
                >
                  <span className="truncate">{conversationLabel(summary)}</span>
                  <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                    {summary.conversation.kind === "group" ? t("notificationsBell.group") : t("forwardMessage.direct")}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
        <div className="flex justify-end border-t border-[var(--border-subtle)] p-2">
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="min-h-9 rounded-md px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}

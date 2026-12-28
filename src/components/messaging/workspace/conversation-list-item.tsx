"use client";

import { formatInboxTimestamp } from "@/components/messaging/workspace/messages-formatters";
import { useOngoingCall } from "@/components/messaging/workspace/ongoing-call";
import {
  GroupAvatar,
  groupAvatarMembers,
} from "@/components/social/group-avatar";
import { UserNameplateCard } from "@/components/social/user-nameplate-card";
import { MAX_GROUP_MEMBERS } from "@/modules/messaging/messaging-schemas";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function ConversationListItem({
  item,
  isSelected,
  isCallHere,
  isMuted,
  onSelect,
}: {
  item: ConversationSummary;
  isSelected: boolean;
  /** Este aparelho está na chamada desta conversa. */
  isCallHere: boolean;
  isMuted: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  const ongoingCall = useOngoingCall(item);
  const callLabel = isCallHere
    ? t("conversationListItem.youAreInThisCall")
    : (ongoingCall?.label ?? null);
  const peer = item.directPeer;
  const hasUnread = item.unreadCount > 0;
  const isGroup = item.conversation.kind === "group";

  return (
    <UserNameplateCard
      userId={isGroup ? undefined : peer?.id}
      name={item.displayTitle}
      username={peer?.username}
      avatarUrl={peer?.avatar_url}
      avatarPath={peer?.avatar_path}
      avatarSize="md"
      avatarSlot={
        isGroup ? (
          <GroupAvatar
            name={item.displayTitle}
            members={groupAvatarMembers(
              item.members,
              item.currentMember.user_id,
            )}
            size="md"
          />
        ) : undefined
      }
      badges={!isGroup ? peer?.discord_badges : undefined}
      maxBadges={3}
      nameplateType={!isGroup ? peer?.nameplate_type : "none"}
      nameplatePreset={!isGroup ? peer?.nameplate_preset : "none"}
      nameplatePath={!isGroup ? peer?.nameplate_path : null}
      nameplateImageUrl={!isGroup ? peer?.nameplate_image_url : null}
      statusDot={callLabel ? "call" : "none"}
      selected={isSelected}
      highlightTitle={hasUnread}
      onClick={onSelect}
      titleSuffix={
        isMuted ? (
          <span
            aria-label={t("conversationListItem.mutedConversation")}
            title={t("notificationsBell.notificationsMuted")}
            className="inline-flex shrink-0 text-[var(--text-secondary)]"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
              <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              <line x1="2" x2="22" y1="2" y2="22" />
            </svg>
          </span>
        ) : null
      }
      metaRight={
        <span
          className={`shrink-0 text-[11px] ${
            hasUnread
              ? "font-bold text-[var(--accent-primary-hover)]"
              : "text-[var(--text-secondary)]"
          }`}
        >
          {formatInboxTimestamp(
            item.conversation.last_message_at ?? item.conversation.updated_at,
          )}
        </span>
      }
      subtitle={
        <span
          className={
            callLabel
              ? "font-semibold text-[var(--status-success)]"
              : hasUnread
                ? "font-semibold text-[var(--text-primary)]"
                : "text-[var(--text-secondary)]"
          }
        >
          {callLabel ||
            item.conversation.last_message_preview ||
            (isGroup
              ? `${item.activeMemberCount}/${MAX_GROUP_MEMBERS} participantes`
              : peer
                ? t("conversationListItem.usernameTapToChat", { username: peer.username })
                : t("messageThread.directConversation"))}
        </span>
      }
      trailing={
        hasUnread ? (
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1.5 text-[11px] font-bold text-[var(--accent-primary-fg)]">
            {item.unreadCount > 9 ? "9+" : item.unreadCount}
          </span>
        ) : null
      }
    />
  );
}

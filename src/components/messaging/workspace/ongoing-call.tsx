"use client";

import { useMemo } from "react";
import { CallIcon } from "@/components/messaging/call-controls";
import { getFirstName } from "@/components/messaging/workspace/messages-formatters";
import { UserAvatar } from "@/components/social/user-avatar";
import type { ConversationSummary } from "@/modules/messaging/messaging-service";
import {
  describeCallRoom,
  useCallRoomMemberIds,
} from "@/modules/messaging/voice-call/call-room-observer";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const MAX_AVATARS = 3;

export interface OngoingCall {
  members: ConversationSummary["members"];
  /** "Ana e Bia estão em chamada" */
  label: string;
  isMineElsewhere: boolean;
}

/** Chamada em andamento na conversa, da qual este aparelho não participa. */
export function useOngoingCall(
  summary: ConversationSummary,
): OngoingCall | null {
  const { members } = summary;
  const currentUserId = summary.currentMember.user_id;
  const memberIds = useMemo(
    () => members.map((entry) => entry.member.user_id),
    [members],
  );
  const inCallIds = useCallRoomMemberIds(summary.conversation.id, memberIds);

  return useMemo(() => {
    const inCall = inCallIds.flatMap(
      (id) => members.find((entry) => entry.member.user_id === id) ?? [],
    );
    if (inCall.length === 0) {
      return null;
    }
    const isMineElsewhere = inCallIds.includes(currentUserId);
    return {
      members: inCall,
      isMineElsewhere,
      label: isMineElsewhere
        ? translateForScreen("ongoingCall.youAreInThisCallOn")
        : describeCallRoom(
            inCall.map(({ profile }) =>
              getFirstName(profile.full_name, profile.username),
            ),
          ),
    };
  }, [currentUserId, inCallIds, members]);
}

/** Faixa da conversa: quem já está em chamada e o botão para entrar sem tocar. */
export function OngoingCallBanner({
  call,
  disabled,
  isJoining,
  onJoin,
}: {
  call: OngoingCall;
  disabled: boolean;
  isJoining: boolean;
  onJoin: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mx-3 mt-2 flex shrink-0 items-center gap-3 rounded-xl border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 px-3 py-2 sm:mx-4">
      <span aria-hidden="true" className="flex shrink-0 -space-x-2">
        {call.members.slice(0, MAX_AVATARS).map(({ profile }) => (
          <UserAvatar
            key={profile.id}
            name={profile.full_name}
            username={profile.username}
            avatarUrl={profile.avatar_url}
            avatarPath={profile.avatar_path}
            size="sm"
            className="rounded-full! ring-2 ring-[var(--bg-surface)]"
          />
        ))}
      </span>
      <p
        role="status"
        className="min-w-0 flex-1 text-xs font-semibold text-[var(--text-primary)] sm:text-sm"
      >
        {call.label}
      </p>
      <button
        type="button"
        disabled={disabled || isJoining}
        onClick={onJoin}
        className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--status-voice)] px-4 text-xs font-semibold text-[var(--status-voice-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
      >
        <CallIcon name="phone" size={15} />
        {isJoining
          ? t("connect.phone.submitting")
          : call.isMineElsewhere
            ? t("ongoingCall.bringItHere")
            : t("nav.route.auth")}
      </button>
    </div>
  );
}

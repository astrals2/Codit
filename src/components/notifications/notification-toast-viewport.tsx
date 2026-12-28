"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/social/user-avatar";
import {
  dismissAppToast,
  getAppToastsSnapshot,
  runAppToastAction,
  subscribeAppToasts,
  type AppToastTone,
} from "@/lib/app-toast";
import type { NotificationCategory } from "@/lib/supabase/database.types";
import { mapRowCategoryToPrefKey } from "@/modules/notifications/notification-schemas";
import {
  useNotificationsOptional,
  type ActiveNotificationToast,
} from "@/modules/notifications/notifications-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

const EMPTY_APP_TOASTS: ReturnType<typeof getAppToastsSnapshot> = [];

const TOAST_CATEGORY_LABELS: Record<NotificationCategory, TranslationKey> = {
  message: "conversationListSidebar.newMessage",
  voice_call: "notificationsBell.voiceCall",
  project_like: "notificationToastViewport.projectLiked",
  project_comment: "notificationToastViewport.newComment",
  friend_request: "notificationToastViewport.friendRequest",
  friend_accepted: "notificationToast.friendAccepted",
  group_invite: "notificationToastViewport.groupInvite",
  classroom: "notificationsBell.class",
  achievement: "notificationsBell.achievement",
  duel: "notificationToastViewport.codeDuel",
  applause: "notificationsBell.applause",
  streak: "learning.stats.streak",
};

const APP_TOAST_TONE_STYLES: Record<
  AppToastTone,
  { badge: string; label: TranslationKey; border: string }
> = {
  error: {
    badge: "bg-[var(--status-error)]/15 text-[var(--status-error)] dark:text-[var(--status-error)]",
    label: "notificationToastViewport.error",
    border: "border-[var(--status-error)]/35",
  },
  warning: {
    badge: "bg-[var(--status-warning)]/15 text-[var(--status-warning)] dark:text-[var(--status-warning)]",
    label: "admin.announcements.tone.warning",
    border: "border-[var(--status-warning)]/35",
  },
  info: {
    badge: "bg-accent-soft text-[var(--accent-primary-hover)]",
    label: "notificationToast.notice",
    border: "border-[var(--border-subtle)]",
  },
  success: {
    badge: "bg-[var(--status-success)]/15 text-[var(--status-success)] dark:text-[var(--status-success)]",
    label: "notificationToastViewport.done",
    border: "border-[var(--status-success)]/35",
  },
};

export function NotificationToastViewport() {
  const { t } = useI18n();
  const router = useRouter();
  const notifications = useNotificationsOptional();
  const appToasts = useSyncExternalStore(
    subscribeAppToasts,
    getAppToastsSnapshot,
    () => EMPTY_APP_TOASTS,
  );

  const notificationToasts = notifications?.toasts ?? [];

  if (notificationToasts.length === 0 && appToasts.length === 0) {
    return null;
  }

  function handleOpenToast(toast: ActiveNotificationToast) {
    notifications?.dismissToast(toast.id);
    if (toast.linkHref) {
      router.push(toast.linkHref);
    }
  }

  function handleMuteToastSource(toast: ActiveNotificationToast) {
    if (!notifications) {
      return;
    }
    if (
      toast.conversationId &&
      (toast.category === "message" || toast.category === "voice_call")
    ) {
      notifications.toggleConversationMute(toast.conversationId);
    } else {
      notifications.setCategoryEnabled(
        mapRowCategoryToPrefKey(toast.category),
        false,
      );
    }
    notifications.dismissToast(toast.id);
  }

  return (
    <div
      aria-live="polite"
      aria-label={t("notificationToastViewport.systemNotificationsAndAlerts")}
      className="pointer-events-none fixed inset-x-0 top-[calc(4rem+var(--codit-safe-top))] z-50 flex flex-col items-end gap-2 pl-[calc(0.75rem+var(--codit-safe-left))] pr-[calc(0.75rem+var(--codit-safe-right))] sm:left-auto sm:right-5 sm:w-96 sm:pl-0 sm:pr-0"
    >
      {appToasts.map((toast) => {
        const toneStyle = APP_TOAST_TONE_STYLES[toast.tone];
        const isAlert = toast.tone === "error" || toast.tone === "warning";

        return (
          <div
            key={toast.id}
            role={isAlert ? "alert" : "status"}
            aria-live={isAlert ? "assertive" : "polite"}
            className={`codit-toast pointer-events-auto w-full rounded-2xl border ${toneStyle.border} bg-[var(--bg-elevated)]/95 p-3.5 shadow-xl backdrop-blur-md transition-opacity motion-reduce:transition-none`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${toneStyle.badge}`}
                >
                  {t(toneStyle.label)}
                </span>
                <button
                  type="button"
                  onClick={() => dismissAppToast(toast.id)}
                  aria-label={t("notificationToastViewport.closeAlert")}
                  className="rounded px-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                >
                  {t("common.close")}
                </button>
              </div>
              <p className="text-xs font-bold text-[var(--text-primary)]">{toast.title}</p>
              {toast.detail ? (
                <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {toast.detail}
                </p>
              ) : null}
              {toast.action ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => runAppToastAction(toast.id)}
                    className="rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    {toast.action.label}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}

      {notificationToasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="codit-toast pointer-events-auto w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 p-3.5 shadow-xl backdrop-blur-md transition-opacity motion-reduce:transition-none"
        >
          <div className="flex items-start gap-2.5">
            {toast.actor ? (
              <UserAvatar
                name={toast.actor.fullName}
                username={toast.actor.username}
                avatarUrl={toast.actor.avatarUrl}
                size="sm"
              />
            ) : null}

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary-hover)]">
                  {t(TOAST_CATEGORY_LABELS[toast.category])}
                </span>
                <button
                  type="button"
                  onClick={() => notifications?.dismissToast(toast.id)}
                  aria-label={t("notificationToastViewport.closeNotification")}
                  className="rounded px-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                >
                  {t("common.close")}
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleOpenToast(toast)}
                className="block w-full rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <p className="truncate text-xs font-bold text-[var(--text-primary)]">
                  {toast.title}
                </p>
                {toast.body ? (
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                    {toast.body}
                  </p>
                ) : null}
              </button>

              <div className="flex items-center justify-between gap-2 pt-1">
                {toast.linkHref ? (
                  <button
                    type="button"
                    onClick={() => handleOpenToast(toast)}
                    className="rounded text-[11px] font-semibold text-[var(--accent-primary-hover)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                  >
                    {t("common.open")}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => handleMuteToastSource(toast)}
                  className="rounded text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
                >
                  {toast.conversationId && toast.category === "message"
                    ? t("notificationToastViewport.muteConversation")
                    : t("notificationToastViewport.muteType")}
                </button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

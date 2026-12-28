"use client";

import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { useMemo, useRef, useState } from "react";
import { NotificationPreferencesPanel } from "@/components/notifications/notification-preferences-panel";
import { UserAvatar } from "@/components/social/user-avatar";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { emitOpenFriendshipsDrawer } from "@/lib/social-events";
import type { NotificationCategory } from "@/lib/supabase/database.types";
import { useAuth } from "@/modules/auth/auth-provider";
import { mapRowCategoryToPrefKey } from "@/modules/notifications/notification-schemas";
import {
  useNotifications,
  type FeedNotificationItem,
} from "@/modules/notifications/notifications-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";

type BellTab = "activity" | "preferences";
type ActivityFilter = "all" | "unread";

const CATEGORY_LABELS: Record<NotificationCategory, TranslationKey> = {
  message: "admin.reports.target.message",
  voice_call: "notificationsBell.voiceCall",
  project_like: "notificationsBell.like",
  project_comment: "notificationsBell.comment",
  friend_request: "notificationsBell.friendship",
  friend_accepted: "notificationsBell.newFriend",
  group_invite: "notificationsBell.group",
  classroom: "notificationsBell.class",
  achievement: "notificationsBell.achievement",
  duel: "notificationsBell.duel",
  applause: "notificationsBell.applause",
  streak: "learning.stats.streak",
};

function formatNotificationTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  const diffMs = Date.now() - timestamp;
  if (diffMs >= 0 && diffMs < 60_000) {
    return translateForScreen("notificationsBell.justNow");
  }
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin > 0 && diffMin < 60) {
    return `${diffMin} min`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours > 0 && diffHours < 24) {
    return `${diffHours} h`;
  }
  return new Intl.DateTimeFormat(readScreenLocale(), {
    day: "2-digit",
    month: "2-digit",
  }).format(timestamp);
}

function CategoryMiniIcon({ category }: { category: NotificationCategory }) {
  switch (category) {
    case "message":
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case "voice_call":
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
        </svg>
      );
    case "project_like":
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    case "project_comment":
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
      );
    case "friend_request":
    case "friend_accepted":
    case "group_invite":
    case "classroom":
    case "achievement":
    case "duel":
    case "applause":
    case "streak":
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
  }
}

export function NotificationsNavbarControl() {
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const {
    prefs,
    browserPermission,
    visibleItems,
    unreadBadgeCount,
    isLoading,
    migrationMissing,
    refreshNotifications,
    markItemAsRead,
    markAllAsRead,
    removeNotificationItem,
    clearRead,
    setCategoryEnabled,
    toggleConversationMute,
    requestBrowserPermission,
  } = useNotifications();

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<BellTab>("activity");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    open,
    containerRef: dialogRef,
    onClose: () => setOpen(false),
  });

  const filteredItems = useMemo(() => {
    if (filter === "unread") {
      return visibleItems.filter((item) => item.isUnread);
    }
    return visibleItems;
  }, [filter, visibleItems]);

  if (!userId) {
    return null;
  }

  function handleOpenModal() {
    setOpen((current) => {
      const next = !current;
      if (next) {
        void refreshNotifications();
      }
      return next;
    });
  }

  async function handleSelectNotification(item: FeedNotificationItem) {
    await markItemAsRead(item);
    setOpen(false);

    if (item.category === "friend_request" && !item.linkHref) {
      emitOpenFriendshipsDrawer("requests");
      return;
    }

    if (item.linkHref) {
      router.push(item.linkHref);
    }
  }

  const hasReadItems = visibleItems.some(
    (item) => !item.isUnread && item.source !== "unread_conversation",
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleOpenModal}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          prefs.muteAll
            ? t("notificationsBell.notificationsMuted")
            : unreadBadgeCount > 0
              ? t("notificationsBell.notificationsCountUnread", { count: unreadBadgeCount > 9 ? "9+" : unreadBadgeCount })
              : t("notificationsBell.notifications")
        }
        title={prefs.muteAll ? t("notificationsBell.notificationsMuted") : t("notificationsBell.notifications")}
        className={`relative inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
          open
            ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
            : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
        }`}
      >
        {prefs.muteAll ? (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-[var(--text-muted)]"
          >
            <path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" />
            <path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            <line x1="2" x2="22" y1="2" y2="22" />
          </svg>
        ) : (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
        )}

        {!prefs.muteAll && unreadBadgeCount > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]">
            {unreadBadgeCount > 9 ? "9+" : unreadBadgeCount}
          </span>
        ) : null}
      </button>

      {open && typeof document !== "undefined" ? createPortal((
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("notificationsBell.notificationCenter")}
          className="codit-safe-modal fixed inset-0 z-50 flex items-end justify-center bg-black/50 lg:items-start lg:justify-start lg:bg-transparent"
        >
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="absolute inset-0"
          />

          <div
            ref={dialogRef}
            className="relative z-10 flex max-h-[calc(100dvh-var(--codit-safe-top)-var(--codit-safe-bottom)-1.5rem)] w-full flex-col overflow-hidden rounded-t-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm lg:ml-[228px] lg:mt-3 lg:max-h-[calc(100dvh-2rem)] lg:w-[420px] lg:rounded-lg"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 pb-3 pt-4">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  {t("notificationsBell.notifications")}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {prefs.muteAll
                    ? t("notificationsBell.quietModeIsOnRightNow")
                    : unreadBadgeCount > 0
                      ? t("notificationsBell.pendingAlertsCount", { count: unreadBadgeCount })
                      : t("notificationsBell.youAreAllCaughtUp")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                {t("common.close")}
              </button>
            </div>

            {/* Abas Atividade / Preferências */}
            <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] px-4 py-2">
              <button
                type="button"
                onClick={() => setActiveTab("activity")}
                className={`min-h-8 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  activeTab === "activity"
                    ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t("lesson.phase.activity")}
                {unreadBadgeCount > 0 && !prefs.muteAll
                  ? ` (${unreadBadgeCount})`
                  : ""}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("preferences")}
                className={`min-h-8 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                  activeTab === "preferences"
                    ? "bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t("notificationsBell.preferencesAndMute")}
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[calc(1.25rem+var(--codit-safe-bottom))] md:pb-4">
              {activeTab === "activity" && browserPermission === "default" ? (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-primary)]/35 bg-accent-soft/40 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      {t("notificationsBell.getAlertsOutsideCodit")}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {t("notificationsBell.theSystemCanNotifyYouWhile")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void requestBrowserPermission()}
                    className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-opacity hover:opacity-90"
                  >
                    {t("notificationsBell.turnOnAlerts")}
                  </button>
                </div>
              ) : browserPermission === "denied" && activeTab === "activity" ? (
                <p
                  role="status"
                  className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]"
                >
                  {t("notificationsBell.alertsAreBlockedInTheSystem")}
                </p>
              ) : null}

              {activeTab === "preferences" ? (
                <NotificationPreferencesPanel compact />
              ) : (
                <div className="space-y-3">
                  {migrationMissing ? (
                    <div
                      role="status"
                      className="rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-3 text-xs leading-relaxed text-[var(--text-primary)]"
                    >
                      <p className="font-semibold">
                        {t("notificationsBell.notificationHistoryIsNotSetUp")}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {t("notificationsBell.messageAndCallAlertsAlreadyWork")}{" "}
                        <code className="font-mono text-[var(--text-primary)]">
                          20261124000004_add_notifications_system.sql
                        </code>{" "}
                        {t("notificationsBell.inSupabase")}
                      </p>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: "all", label: t("admin.reports.status.all") },
                          { id: "unread", label: t("notificationsBell.unread") },
                        ] as const
                      ).map((tab) => {
                        const selected = filter === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setFilter(tab.id)}
                            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                              selected
                                ? "bg-[var(--text-primary)] text-[var(--bg-canvas)]"
                                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      {unreadBadgeCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => void markAllAsRead()}
                          className="text-xs font-semibold text-[var(--accent-primary-hover)] hover:underline"
                        >
                          {t("notificationsBell.markAsRead")}
                        </button>
                      ) : null}
                      {hasReadItems ? (
                        <button
                          type="button"
                          onClick={() => void clearRead()}
                          className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                        >
                          {t("notificationsBell.clearRead")}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {isLoading && filteredItems.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
                      {t("notificationsBell.loadingNotifications")}
                    </div>
                  ) : filteredItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35 p-6 text-center">
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {prefs.muteAll
                          ? t("notificationsBell.notificationsMuted")
                          : filter === "unread"
                            ? t("notificationsBell.noPendingNotifications")
                            : t("notificationsBell.nothingHereYet")}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {prefs.muteAll
                          ? t("notificationsBell.turnOffQuietModeUnderPreferences")
                          : t("notificationsBell.messagesVoiceCallsLikesCommentsAnd")}
                      </p>
                      {prefs.muteAll ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab("preferences")}
                          className="mt-3 inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          {t("notificationsBell.adjustPreferences")}
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {filteredItems.map((item) => {
                        const prefKey = mapRowCategoryToPrefKey(item.category);
                        return (
                          <li
                            key={item.id}
                            className={`rounded-lg border p-3 transition-colors ${
                              item.isUnread
                                ? "border-[var(--accent-primary)]/45 bg-accent-soft/35"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80"
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="shrink-0 pt-0.5">
                                {item.actor ? (
                                  <UserAvatar
                                    name={item.actor.fullName}
                                    username={item.actor.username}
                                    avatarUrl={item.actor.avatarUrl}
                                    size="sm"
                                  />
                                ) : (
                                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--accent-primary-hover)]">
                                    <CategoryMiniIcon
                                      category={item.category}
                                    />
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSelectNotification(item)
                                  }
                                  className="block w-full text-left focus:outline-none"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                                      <CategoryMiniIcon
                                        category={item.category}
                                      />
                                      <span>
                                        {t(CATEGORY_LABELS[item.category])}
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                                      <span>
                                        {formatNotificationTime(item.createdAt)}
                                      </span>
                                      {item.isUnread ? (
                                        <span
                                          aria-label={t("notificationsBell.unreadItem")}
                                          className="h-2 w-2 rounded-full bg-[var(--accent-primary)]"
                                        />
                                      ) : null}
                                    </span>
                                  </div>

                                  <p className="mt-1 text-xs font-semibold leading-snug text-[var(--text-primary)]">
                                    {item.title}
                                  </p>
                                  {item.body ? (
                                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                                      {item.body}
                                    </p>
                                  ) : null}
                                </button>

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {item.category === "friend_request" ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void markItemAsRead(item);
                                        setOpen(false);
                                        emitOpenFriendshipsDrawer("requests");
                                      }}
                                      className="text-[11px] font-semibold text-[var(--accent-primary-hover)] hover:underline"
                                    >
                                      {t("notificationsBell.seeRequests")}
                                    </button>
                                  ) : null}

                                  {item.conversationId &&
                                  (item.category === "message" ||
                                    item.category === "voice_call") ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        toggleConversationMute(
                                          item.conversationId!,
                                        )
                                      }
                                      className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                                    >
                                      {t("notificationsBell.muteConversation")}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCategoryEnabled(prefKey, false)
                                      }
                                      className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                                    >
                                      {t("notificationsBell.muteCategory")}
                                    </button>
                                  )}

                                  {item.source !== "unread_conversation" ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void removeNotificationItem(item)
                                      }
                                      className="ml-auto text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    >
                                      {t("classroom.remove")}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      ), document.body) : null}
    </div>
  );
}

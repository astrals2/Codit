"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, ViewTransition } from "react";
import { AuthHeaderControls } from "@/components/auth/auth-header-controls";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { SeasonalGarland } from "@/components/seasonal/seasonal-garland";
import { importWithRetry } from "@/lib/lazy-import";
import { useShowTabLabels } from "@/modules/settings/nav-labels-settings";
import { AppearanceNavbarControl } from "@/components/layout/appearance-menu";
import {
  isCommandPaletteShortcut,
  isShortcutsHelpShortcut,
} from "@/components/layout/command-palette-shortcuts";
import { NotificationsNavbarControl } from "@/components/notifications/notifications-bell-menu";
import { SidebarUserPanel } from "@/components/layout/sidebar-user-panel";
import {
  ADMIN_NAV_ITEM,
  isNavItemActive,
  resolveRouteTitleKey,
  SHELL_NAV_ITEMS,
  shouldShowTopNavbar,
  type NavIconKey,
} from "@/lib/navigation";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  subscribeFriendshipsChanged,
  subscribeMessagesChanged,
  subscribeOpenFriendshipsDrawer,
  type FriendshipsDrawerTab,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { listUserConversations } from "@/modules/messaging/messaging-service";
import { useVoiceCall } from "@/modules/messaging/voice-call-provider";
import { shouldDeliverNotification } from "@/modules/notifications/notification-schemas";
import { useNotificationsOptional } from "@/modules/notifications/notifications-provider";
import {
  listUserFriendships,
  type UserFriendshipsBundle,
} from "@/modules/social/social-service";
import { translateForScreen } from "@/modules/i18n/i18n-service";

// PERF-01: paleta e amizades só carregam quando abertas.
const CommandPalette = dynamic(
  () => importWithRetry(() => import("@/components/layout/command-palette")).then((mod) => mod.CommandPalette),
  { ssr: false },
);
const FriendshipsDrawer = dynamic(
  () => importWithRetry(() => import("@/components/social/friendships-drawer")).then((mod) => mod.FriendshipsDrawer),
  { ssr: false },
);

const EMPTY_FRIENDSHIPS: UserFriendshipsBundle = {
  raw: [],
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
};

function NavItemIcon({
  icon,
  size = 16,
}: {
  icon: NavIconKey;
  size?: number;
}) {
  switch (icon) {
    case "home":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V9.5Z" />
        </svg>
      );
    case "tracks":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          <path d="M8 7h8" />
          <path d="M8 11h6" />
        </svg>
      );
    case "projects":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    case "community":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20" />
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
        </svg>
      );
    case "messages":
      return (
        <svg
          width={size}
          height={size}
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
    case "profile":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M20 21a8 8 0 0 0-16 0" />
        </svg>
      );
    case "classroom":
      return (
        <svg
          width={size}
          height={size}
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
    case "admin":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
  }
}

export function AppShell({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  const isOnline = useIsOnline();
  const { user, isAdmin, isLoading: isAuthLoading, isConfigured } = useAuth();
  const showTabLabels = useShowTabLabels();
  const { t } = useI18n();
  const { activeCall } = useVoiceCall();
  const notifications = useNotificationsOptional();
  const userId = user?.id ?? null;

  const [friendshipsBundle, setFriendshipsBundle] =
    useState<UserFriendshipsBundle>(EMPTY_FRIENDSHIPS);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [loadingFriendships, setLoadingFriendships] = useState(false);
  const [friendshipsError, setFriendshipsError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<FriendshipsDrawerTab>("friends");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);

  // Atalhos globais: Ctrl+K abre a paleta e ? abre a ajuda de atalhos.
  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if (isCommandPaletteShortcut(event)) {
        event.preventDefault();
        setShortcutsHelpOpen(false);
        setCommandPaletteOpen((current) => !current);
        return;
      }
      if (isShortcutsHelpShortcut(event)) {
        event.preventDefault();
        setCommandPaletteOpen(false);
        setShortcutsHelpOpen((current) => !current);
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  const incomingCountRef = useRef(0);
  useEffect(() => {
    incomingCountRef.current = friendshipsBundle.incomingRequests.length;
  }, [friendshipsBundle.incomingRequests.length]);

  useEffect(() => {
    if (!isConfigured || isAuthLoading) {
      return;
    }

    let cancelled = false;

    async function loadFriendships() {
      if (!userId) {
        await Promise.resolve();
        if (!cancelled) {
          setFriendshipsBundle(EMPTY_FRIENDSHIPS);
          setFriendshipsError(null);
          setLoadingFriendships(false);
        }
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      await Promise.resolve();
      if (cancelled) {
        return;
      }

      setLoadingFriendships(true);
      try {
        const bundle = await listUserFriendships(userId, client);
        if (cancelled) {
          return;
        }
        setFriendshipsBundle(bundle);
        setFriendshipsError(null);
      } catch (error) {
        if (cancelled) {
          return;
        }
        setFriendshipsError(
          error instanceof Error
            ? error.message
            : translateForScreen("topNavbar.couldNotLoadYourFriends"),
        );
      } finally {
        if (!cancelled) {
          setLoadingFriendships(false);
        }
      }
    }

    void loadFriendships();
    const unsubscribe = subscribeFriendshipsChanged(() => {
      void loadFriendships();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isAuthLoading, isConfigured, userId]);

  useEffect(() => {
    if (!isConfigured || isAuthLoading || notifications) {
      return;
    }

    let cancelled = false;

    async function loadUnreadCount() {
      if (!userId) {
        await Promise.resolve();
        if (!cancelled) {
          setUnreadMessagesCount(0);
        }
        return;
      }

      const client = getSupabaseClient();
      if (!client) {
        return;
      }

      try {
        const summaries = await listUserConversations(userId, client);
        if (cancelled) {
          return;
        }
        const totalUnread = summaries.reduce(
          (sum, item) => sum + item.unreadCount,
          0,
        );
        setUnreadMessagesCount(totalUnread);
      } catch {
        // Silencioso antes da aplicação da migração de mensagens.
      }
    }

    void loadUnreadCount();
    const unsubMessages = subscribeMessagesChanged(() => {
      void loadUnreadCount();
    });
    const unsubFriends = subscribeFriendshipsChanged(() => {
      void loadUnreadCount();
    });

    return () => {
      cancelled = true;
      unsubMessages();
      unsubFriends();
    };
  }, [isAuthLoading, isConfigured, notifications, userId]);

  async function refreshFriendshipsNow() {
    if (!userId || !isConfigured) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setLoadingFriendships(true);
    setFriendshipsError(null);
    try {
      const bundle = await listUserFriendships(userId, client);
      setFriendshipsBundle(bundle);
    } catch (error) {
      setFriendshipsError(
        error instanceof Error
          ? error.message
          : t("topNavbar.couldNotUpdateYourFriends"),
      );
    } finally {
      setLoadingFriendships(false);
    }
  }

  useEffect(() => {
    return subscribeOpenFriendshipsDrawer((requestedTab) => {
      const nextTab =
        requestedTab ?? (incomingCountRef.current > 0 ? "requests" : "friends");
      setDrawerTab(nextTab);
      setDrawerOpen(true);
    });
  }, []);

  function handleOpenDrawer() {
    const defaultTab: FriendshipsDrawerTab =
      friendshipsBundle.incomingRequests.length > 0 ? "requests" : "friends";
    setDrawerTab(defaultTab);
    setDrawerOpen(true);
    if (userId && isOnline && isConfigured) {
      void refreshFriendshipsNow();
    }
  }

  if (!shouldShowTopNavbar(pathname)) {
    return children ? (
      <div className="codit-safe-x flex-1">{children}</div>
    ) : null;
  }

  const routeTitle = t(resolveRouteTitleKey(pathname));
  const showFriendRequestsBadge = notifications
    ? shouldDeliverNotification(notifications.prefs, "friend_request").allowBadge
    : true;
  const incomingCount = showFriendRequestsBadge
    ? friendshipsBundle.incomingRequests.length
    : 0;
  const effectiveUnreadMessagesCount = notifications
    ? notifications.unreadConversations.reduce((sum, item) => {
        const delivery = shouldDeliverNotification(
          notifications.prefs,
          "message",
          { conversationId: item.conversation.id },
        );
        return delivery.allowBadge ? sum + item.unreadCount : sum;
      }, 0)
    : unreadMessagesCount;

  return (
    <>
      {/* Desktop (lg+): Sidebar fixa à esquerda w-[280px] */}
      <aside
        aria-label={t("nav.sidebarLabel")}
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-[280px] lg:flex-col lg:border-r lg:border-[var(--border-subtle)] lg:bg-[var(--bg-surface)]"
      >
        <div className="relative flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2 rounded-md focus:outline-none"
          >
            <OctopyBadge size={24} className="shrink-0 rounded-md" />
            <span className="truncate font-display text-sm font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              Codit
            </span>
          </Link>
          <NotificationsNavbarControl />
          <SeasonalGarland />
        </div>

        <div className="shrink-0 px-2 pt-2.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-keyshortcuts="Control+K"
            className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong,var(--border-subtle))] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <span className="flex min-w-0 items-center gap-2">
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
                className="shrink-0"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span className="truncate">{t("nav.search")}…</span>
            </span>
            <kbd className="shrink-0 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              Ctrl+K
            </kbd>
          </button>
        </div>

        <nav
          aria-label={t("nav.mainNavigation")}
          className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3"
        >
          {SHELL_NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            const isMessages = item.icon === "messages";
            const itemLabel = t(item.labelKey);
            const itemDesc = t(item.descriptionKey);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={itemDesc}
                className={`relative isolate flex h-9 items-center justify-between gap-2 rounded-md px-2.5 text-[13px] transition-colors ${
                  active
                    ? "font-medium text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active ? (
                  <ViewTransition
                    name="codit-nav-pill"
                    share="codit-pill"
                    default="none"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 -z-10 rounded-md bg-[var(--accent-soft)]"
                    />
                  </ViewTransition>
                ) : null}
                <span className="flex min-w-0 items-center gap-2.5">
                  <NavItemIcon icon={item.icon} size={16} />
                  <span className="truncate">{itemLabel}</span>
                </span>
                {isMessages && activeCall ? (
                  <span
                    aria-label={t("nav.activeCall")}
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--status-voice)]"
                  />
                ) : isMessages && userId && effectiveUnreadMessagesCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]">
                    {effectiveUnreadMessagesCount > 9
                      ? "9+"
                      : effectiveUnreadMessagesCount}
                  </span>
                ) : null}
              </Link>
            );
          })}

          {isAdmin ? (
            <Link
              href={ADMIN_NAV_ITEM.href}
              aria-current={
                isNavItemActive(pathname, ADMIN_NAV_ITEM.href)
                  ? "page"
                  : undefined
              }
              title={t(ADMIN_NAV_ITEM.descriptionKey)}
              className={`flex h-9 items-center justify-between gap-2 rounded-md px-2.5 text-[13px] transition-colors ${
                isNavItemActive(pathname, ADMIN_NAV_ITEM.href)
                  ? "bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <NavItemIcon icon="admin" size={16} />
                <span className="truncate">{t(ADMIN_NAV_ITEM.labelKey)}</span>
              </span>
            </Link>
          ) : null}
        </nav>

        <div className="shrink-0 space-y-0.5 border-t border-[var(--border-subtle)] px-2 py-2.5">
          <button
            type="button"
            onClick={() => setShortcutsHelpOpen(true)}
            aria-label={t("nav.shortcutsLabel")}
            title={t("topNavbar.keyboardShortcuts")}
            className="flex h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-2.5">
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
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="M6 8h.001" />
                <path d="M10 8h.001" />
                <path d="M14 8h.001" />
                <path d="M18 8h.001" />
                <path d="M8 12h.001" />
                <path d="M12 12h.001" />
                <path d="M16 12h.001" />
                <path d="M7 16h10" />
              </svg>
              <span>{t("nav.shortcuts")}</span>
            </span>
            <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              ?
            </kbd>
          </button>

          <AppearanceNavbarControl variant="sidebar" />

          {userId ? (
          <button
            type="button"
            onClick={handleOpenDrawer}
            aria-expanded={drawerOpen}
            aria-label={
              incomingCount > 0
                ? t("nav.friendsWithRequests", { count: incomingCount })
                : t("nav.openFriends")
            }
            title={t("nav.friends")}
            className="flex h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-2.5">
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
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>{t("nav.friends")}</span>
            </span>
            {userId && incomingCount > 0 ? (
              <span
                aria-hidden="true"
                className="inline-flex h-4 min-w-4 items-center justify-center rounded-md bg-[var(--accent-primary)] px-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]"
              >
                {incomingCount > 9 ? "9+" : incomingCount}
              </span>
            ) : null}
          </button>
          ) : null}

          <div className="pt-1">
            <SidebarUserPanel />
          </div>
        </div>
      </aside>

      {/* Mobile / Android Capacitor (< lg): Top Bar minimalista h-12 */}
      <header className="codit-vt-topbar codit-safe-top codit-safe-x sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:hidden">
        <div className="flex h-12 w-full items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-2">
            {routeTitle === "Codit" ? (
              <Link
                href="/"
                className="flex items-center gap-2 rounded-md focus:outline-none"
              >
                <OctopyBadge size={22} className="shrink-0 rounded-md" />
                <span className="truncate font-display text-sm font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                  Codit
                </span>
              </Link>
            ) : (
              <span className="truncate font-display text-sm font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                {routeTitle}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label={t("nav.openPalette")}
              className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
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
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>
            {isAdmin ? (
              <Link
                href={ADMIN_NAV_ITEM.href}
                aria-label={t(ADMIN_NAV_ITEM.labelKey)}
                title={t(ADMIN_NAV_ITEM.labelKey)}
                aria-current={
                  isNavItemActive(pathname, ADMIN_NAV_ITEM.href)
                    ? "page"
                    : undefined
                }
                className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  isNavItemActive(pathname, ADMIN_NAV_ITEM.href)
                    ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                <NavItemIcon icon="admin" size={16} />
              </Link>
            ) : null}
            <NotificationsNavbarControl />
            <AppearanceNavbarControl variant="icon" />
            <AuthHeaderControls variant="mobile-icon" />
          </div>
        </div>
        <SeasonalGarland />
      </header>

      {/* Área principal fluida */}
      {children ? (
        <div className="codit-mobile-nav-clearance min-w-0 flex-1 pl-[var(--codit-safe-left)] pr-[var(--codit-safe-right)] lg:pl-[calc(280px+var(--codit-safe-left))]">
          <ViewTransition
            key={pathname}
            enter="codit-page-in"
            exit="codit-page-out"
            default="none"
          >
            {children}
          </ViewTransition>
        </div>
      ) : null}

      {/* Mobile / Android Capacitor (< lg): Bottom Tab Bar fixa h-14 */}
      <nav
        aria-label={t("nav.mobileNavigation")}
        className="codit-vt-bottombar codit-snowbank codit-safe-x fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        style={{ paddingBottom: "var(--codit-safe-bottom)" }}
      >
        <div className="grid h-14 grid-cols-6 items-stretch px-0.5">
          {SHELL_NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            const isMessages = item.icon === "messages";
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={t(item.labelKey)}
                className={`relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-md px-0.5 font-medium transition-colors ${
                  active
                    ? "text-[var(--accent-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active ? (
                  <ViewTransition
                    name="codit-tab-pill"
                    share="codit-pill"
                    default="none"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute top-0 h-0.5 w-6 rounded-full bg-[var(--accent-primary)]"
                    />
                  </ViewTransition>
                ) : null}
                <NavItemIcon icon={item.icon} size={showTabLabels ? 18 : 22} />
                {/* Largura da coluna limita o nome: com fonte grande do sistema
                    ele corta com reticências em vez de invadir a aba vizinha. */}
                <span
                  className={
                    showTabLabels
                      ? "block w-full truncate text-center text-[11px] leading-tight tracking-[-0.01em]"
                      : "sr-only"
                  }
                >
                  {t(showTabLabels ? item.shortLabelKey : item.labelKey)}
                </span>
                {isMessages && activeCall ? (
                  <span
                    aria-label={t("nav.activeCall")}
                    className="absolute right-3 top-2 h-2 w-2 rounded-full bg-[var(--status-voice)]"
                  />
                ) : isMessages && userId && effectiveUnreadMessagesCount > 0 ? (
                  <span className="absolute right-2 top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]">
                    {effectiveUnreadMessagesCount > 9
                      ? "9+"
                      : effectiveUnreadMessagesCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </nav>

      {drawerOpen ? (
        <FriendshipsDrawer
          isOpen={drawerOpen}
          activeTab={drawerTab}
          friendshipsBundle={friendshipsBundle}
          isLoading={loadingFriendships}
          error={friendshipsError}
          onSelectTab={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          onRefresh={refreshFriendshipsNow}
        />
      ) : null}

      {commandPaletteOpen || shortcutsHelpOpen ? (
        <CommandPalette
          open={commandPaletteOpen}
          onOpenChange={setCommandPaletteOpen}
          shortcutsOpen={shortcutsHelpOpen}
          onShortcutsOpenChange={setShortcutsHelpOpen}
        />
      ) : null}
    </>
  );
}

export const TopNavbar = AppShell;

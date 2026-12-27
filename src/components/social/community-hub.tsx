"use client";

import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { LanguageBadge, LanguageIcon } from "@/components/sandbox/language-icon";
import { FriendActivityFeed } from "@/components/social/friend-activity-feed";
import { FriendshipActionButton } from "@/components/social/friendship-action-button";
import { ProjectViewerModal } from "@/components/social/project-viewer-modal";
import {
  formatDatePtBr,
  SANDBOX_LANGUAGE_LABELS,
  SANDBOX_VISIBILITY_LABEL_KEYS,
} from "@/components/social/social-labels";
import { UserAvatar } from "@/components/social/user-avatar";
import { SignInGate, SignInGateListPreview } from "@/components/ui/sign-in-gate";
import { UserNameplateCard } from "@/components/social/user-nameplate-card";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { SkeletonList } from "@/components/ui/skeleton";
import {
  emitFriendshipsChanged,
  emitOpenFriendshipsDrawer,
  subscribeFriendshipsChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  PublicProfileRow,
  SandboxLanguage,
} from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { findLanguageForSkill } from "@/modules/profiles/profile-themes";
import { getLanguageMeta } from "@/modules/sandbox/language-catalog";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { formatHandle, uuidSchema } from "@/modules/social/social-schemas";
import {
  getCommunityProjectById,
  listCommunityProjects,
  listUserFriendships,
  resolveRelationStatus,
  searchCommunityUsers,
  type CommunityFeedCursor,
  type CommunityFeedSort,
  type CommunityProjectCard,
  type UserFriendshipsBundle,
} from "@/modules/social/social-service";

type CommunityTab = "feed" | "people" | "friends";
type FeedScope = "all" | "friends";

const EMPTY_FRIENDSHIPS: UserFriendshipsBundle = {
  raw: [],
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
};

export function CommunityHub() {
  const { t } = useI18n();
  const isOnline = useIsOnline();
  const {
    user,
    profile,
    isLoading: isAuthLoading,
    isConfigured,
  } = useAuth();
  const userId = user?.id ?? null;

  const [activeTab, setActiveTab] = useState<CommunityTab>("feed");
  const [searchInput, setSearchInput] = useState("");
  const [feedScope, setFeedScope] = useState<FeedScope>("all");
  const [feedLanguage, setFeedLanguage] = useState<SandboxLanguage | "all">(
    "all",
  );
  const [feedSort, setFeedSort] = useState<CommunityFeedSort>("recent");
  const [feedTextFilter, setFeedTextFilter] = useState("");

  const [initialLoading, setInitialLoading] = useState<boolean>(isConfigured);
  const [feedLoading, setFeedLoading] = useState(false);
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);
  const [peopleLoading, setPeopleLoading] = useState(false);

  const [feedProjects, setFeedProjects] = useState<CommunityProjectCard[]>([]);
  const [feedCursor, setFeedCursor] = useState<CommunityFeedCursor | null>(null);
  const [hasMoreFeed, setHasMoreFeed] = useState(false);
  const [peopleResults, setPeopleResults] = useState<PublicProfileRow[]>([]);
  const [friendshipsBundle, setFriendshipsBundle] =
    useState<UserFriendshipsBundle>(EMPTY_FRIENDSHIPS);

  const [selectedProject, setSelectedProject] =
    useState<CommunityProjectCard | null>(null);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [copiedOwnHandle, setCopiedOwnHandle] = useState(false);

  const searchInputRef = useRef(searchInput);
  const feedScopeRef = useRef(feedScope);
  const feedLanguageRef = useRef(feedLanguage);
  const feedSortRef = useRef(feedSort);
  const handledProjectParamRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedTextFilterRef = useRef("");
  const feedSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Link de aplauso (`?aba=amigos`) abre direto a aba de amigos.
    if (new URLSearchParams(window.location.search).get("aba") === "amigos") {
      void Promise.resolve().then(() => setActiveTab("friends"));
    }
  }, []);

  useEffect(() => {
    searchInputRef.current = searchInput;
  }, [searchInput]);

  useEffect(() => {
    feedScopeRef.current = feedScope;
  }, [feedScope]);

  useEffect(() => {
    feedLanguageRef.current = feedLanguage;
  }, [feedLanguage]);

  useEffect(() => {
    feedSortRef.current = feedSort;
  }, [feedSort]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
      }
      if (feedSearchTimerRef.current !== null) {
        clearTimeout(feedSearchTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    // Visitante não consulta tabelas sociais: vê o SignInGate (UX-03).
    if (!isConfigured || isAuthLoading || !userId) {
      return;
    }

    let cancelled = false;

    async function syncWorkspace() {
      const client = getSupabaseClient();
      if (!client) {
        await Promise.resolve();
        if (!cancelled) {
          setInitialLoading(false);
        }
        return;
      }

      try {
        const [projectsPage, usersData, friendshipsData] = await Promise.all([
          listCommunityProjects(
            {
              viewerId: userId,
              scope: feedScopeRef.current,
              language: feedLanguageRef.current,
              sortBy: feedSortRef.current,
            },
            client,
          ),
          searchCommunityUsers(searchInputRef.current, { limit: 24 }, client),
          userId
            ? listUserFriendships(userId, client)
            : Promise.resolve(EMPTY_FRIENDSHIPS),
        ]);

        if (cancelled) {
          return;
        }

        setFeedProjects(projectsPage.items);
        setFeedCursor(projectsPage.nextCursor);
        setHasMoreFeed(projectsPage.hasMore);
        setPeopleResults(usersData);
        setFriendshipsBundle(friendshipsData);
        setSocialError(null);
      } catch (error) {
        if (cancelled) {
          return;
        }
        setSocialError(
          error instanceof Error
            ? error.message
            : t("community.error.load"),
        );
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
        }
      }
    }

    void syncWorkspace();
    const unsubFriendships = subscribeFriendshipsChanged(() => {
      void syncWorkspace();
    });

    return () => {
      cancelled = true;
      unsubFriendships();
    };
  }, [isAuthLoading, isConfigured, userId, t]);

  useEffect(() => {
    if (
      initialLoading ||
      isAuthLoading ||
      !isConfigured ||
      typeof window === "undefined"
    ) {
      return;
    }

    const rawProjectParam = new URLSearchParams(window.location.search).get(
      "project",
    );
    const parsedProject = uuidSchema.safeParse(rawProjectParam);
    if (!parsedProject.success) {
      return;
    }

    const projectId = parsedProject.data;
    if (handledProjectParamRef.current === projectId) {
      return;
    }
    handledProjectParamRef.current = projectId;

    const existing = feedProjects.find(
      (entry) => entry.project.id === projectId,
    );
    if (existing) {
      void Promise.resolve().then(() => {
        setSelectedProject(existing);
      });
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    let cancelled = false;
    void getCommunityProjectById(projectId, userId, client)
      .then((found) => {
        if (!cancelled && found) {
          setSelectedProject(found);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [feedProjects, initialLoading, isAuthLoading, isConfigured, userId]);

  async function reloadFeed(
    nextScope: FeedScope,
    nextLanguage: SandboxLanguage | "all",
    nextSort: CommunityFeedSort = feedSort,
  ) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setFeedLoading(true);
    setSocialError(null);
    try {
      const projectsPage = await listCommunityProjects(
        {
          viewerId: userId,
          scope: nextScope,
          language: nextLanguage,
          sortBy: nextSort,
          textQuery: feedTextFilterRef.current,
        },
        client,
      );
      setFeedProjects(projectsPage.items);
      setFeedCursor(projectsPage.nextCursor);
      setHasMoreFeed(projectsPage.hasMore);
    } catch (error) {
      setSocialError(
        error instanceof Error
          ? error.message
          : t("community.error.feed"),
      );
    } finally {
      setFeedLoading(false);
    }
  }

  async function handleLoadMoreFeed() {
    if (!hasMoreFeed || !feedCursor || loadingMoreFeed) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setLoadingMoreFeed(true);
    setSocialError(null);
    try {
      const nextPage = await listCommunityProjects(
        {
          viewerId: userId,
          scope: feedScope,
          language: feedLanguage,
          sortBy: feedSort,
          cursor: feedCursor,
          textQuery: feedTextFilterRef.current,
        },
        client,
      );
      setFeedProjects((current) => {
        const seen = new Set(current.map((entry) => entry.project.id));
        const appended = nextPage.items.filter(
          (entry) => !seen.has(entry.project.id),
        );
        return [...current, ...appended];
      });
      setFeedCursor(nextPage.nextCursor);
      setHasMoreFeed(nextPage.hasMore);
    } catch (error) {
      setSocialError(
        error instanceof Error
          ? error.message
          : t("community.error.more"),
      );
    } finally {
      setLoadingMoreFeed(false);
    }
  }

  async function runPeopleSearch(query: string) {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setPeopleLoading(true);
    setSocialError(null);
    try {
      const usersData = await searchCommunityUsers(query, { limit: 24 }, client);
      setPeopleResults(usersData);
    } catch (error) {
      setSocialError(
        error instanceof Error
          ? error.message
          : t("community.error.search"),
      );
    } finally {
      setPeopleLoading(false);
    }
  }

  async function reloadFriendshipsAndFeed() {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    setSocialError(null);
    try {
      const [friendshipsData, projectsPage] = await Promise.all([
        userId
          ? listUserFriendships(userId, client)
          : Promise.resolve(EMPTY_FRIENDSHIPS),
        listCommunityProjects(
          {
            viewerId: userId,
            scope: feedScope,
            language: feedLanguage,
            sortBy: feedSort,
          },
          client,
        ),
      ]);
      setFriendshipsBundle(friendshipsData);
      setFeedProjects(projectsPage.items);
      setFeedCursor(projectsPage.nextCursor);
      setHasMoreFeed(projectsPage.hasMore);
    } catch (error) {
      setSocialError(
        error instanceof Error
          ? error.message
          : t("community.error.refresh"),
      );
    }
  }

  function handleSearchChange(nextValue: string) {
    setSearchInput(nextValue);
    if (activeTab !== "people") {
      return;
    }

    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      void runPeopleSearch(nextValue);
    }, 320);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setActiveTab("people");
    void runPeopleSearch(searchInput);
  }

  function handleFeedScopeChange(nextScope: FeedScope) {
    setFeedScope(nextScope);
    void reloadFeed(nextScope, feedLanguage, feedSort);
  }

  function handleFeedLanguageChange(nextLanguage: SandboxLanguage | "all") {
    setFeedLanguage(nextLanguage);
    void reloadFeed(feedScope, nextLanguage, feedSort);
  }

  function handleFeedSortChange(nextSort: CommunityFeedSort) {
    setFeedSort(nextSort);
    void reloadFeed(feedScope, feedLanguage, nextSort);
  }

  async function handleCopyOwnHandle() {
    if (!profile?.username) {
      return;
    }
    try {
      await navigator.clipboard.writeText(formatHandle(profile.username));
      setCopiedOwnHandle(true);
      setTimeout(() => setCopiedOwnHandle(false), 2000);
    } catch {
      setSocialError(t("community.error.copyHandle"));
    }
  }

  function handleProjectMetaChange(
    projectId: string,
    patch: Partial<
      Pick<
        CommunityProjectCard,
        "likesCount" | "commentsCount" | "likedByViewer"
      >
    >,
  ) {
    setFeedProjects((current) =>
      current.map((item) =>
        item.project.id === projectId ? { ...item, ...patch } : item,
      ),
    );
    setSelectedProject((current) =>
      current && current.project.id === projectId
        ? { ...current, ...patch }
        : current,
    );
  }

  const filteredFeedProjects = useMemo(() => {
    const query = feedTextFilter.trim().toLowerCase().replace(/^@+/, "");
    if (!query) {
      return feedProjects;
    }

    return feedProjects.filter((item) => {
      const titleMatch = item.project.title.toLowerCase().includes(query);
      const descMatch = (item.project.description ?? "")
        .toLowerCase()
        .includes(query);
      const authorNameMatch = (item.author?.full_name ?? "")
        .toLowerCase()
        .includes(query);
      const authorHandleMatch = (item.author?.username ?? "")
        .toLowerCase()
        .includes(query);
      return titleMatch || descMatch || authorNameMatch || authorHandleMatch;
    });
  }, [feedProjects, feedTextFilter]);

  const ownHandle = formatHandle(profile?.username);
  const incomingCount = friendshipsBundle.incomingRequests.length;

  if (isConfigured && !isAuthLoading && !userId) {
    return (
      <main className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <header className="space-y-1 border-b border-[var(--border-subtle)] pb-5">
          <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl">
            {t("community.title")}
          </h1>
          <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("community.guestIntro")}
          </p>
        </header>
        <SignInGate
          title={t("community.gate.title")}
          description={t("community.gate.body")}
          preview={<SignInGateListPreview rows={4} />}
        />
      </main>
    );
  }

  return (
    <main className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Cabeçalho aberto e direto */}
      <header className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl">
            {t("community.title")}
          </h1>
          <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("community.intro")}{" "}
            <code className="font-mono text-xs text-[var(--text-primary)]">
              {t("community.handle")}
            </code>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {userId && profile?.username ? (
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <Link
                href={`/comunidade/perfil?u=${encodeURIComponent(profile.username)}`}
                className="inline-flex min-w-0 items-center gap-2 text-[var(--text-primary)] transition-colors hover:text-[var(--accent-primary)]"
              >
                <UserAvatar
                  name={profile.full_name}
                  username={profile.username}
                  avatarUrl={profile.avatar_url}
                  avatarPath={profile.avatar_path}
                  size="sm"
                />
                <span className="truncate font-mono text-xs font-medium text-[var(--text-secondary)]">
                  {ownHandle}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void handleCopyOwnHandle()}
                className="font-mono text-xs text-[var(--text-muted)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
              >
                {copiedOwnHandle ? t("community.copied") : t("community.copyHandle")}
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {userId && profile?.username ? (
              <button
                type="button"
                onClick={() =>
                  emitOpenFriendshipsDrawer(
                    incomingCount > 0 ? "requests" : "friends",
                  )
                }
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
              >
                <span>{t("community.friends", { count: friendshipsBundle.friends.length })}</span>
                {incomingCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-primary)] px-1 font-mono text-[11px] font-semibold text-[var(--accent-primary-fg)]">
                    +{incomingCount}
                  </span>
                ) : null}
              </button>
            ) : null}

            <Link
              href="/projetos"
              className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
            >
              {t("community.publish")}
            </Link>
          </div>
        </div>
      </header>

      {/* Barra unificada de navegação Feed / Pessoas + busca por @ */}
      <section aria-label={t("community.discovery")} className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <nav
            aria-label={t("community.sections")}
            className="inline-flex w-full items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 sm:w-auto"
          >
            <button
              type="button"
              onClick={() => setActiveTab("feed")}
              className={`min-h-8 flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors sm:flex-initial ${
                activeTab === "feed"
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("community.tab.projects")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("people")}
              className={`min-h-8 flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors sm:flex-initial ${
                activeTab === "people"
                  ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("community.tab.people")}
            </button>
            {userId ? (
              <button
                type="button"
                onClick={() => setActiveTab("friends")}
                className={`min-h-8 flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors sm:flex-initial ${
                  activeTab === "friends"
                    ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t("friendFeed.tab")}
              </button>
            ) : null}
          </nav>

          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-1 flex-wrap items-center gap-2 lg:max-w-md"
          >
            <label htmlFor="codit-community-search" className="sr-only">
              {t("community.search.label")}
            </label>
            <input
              id="codit-community-search"
              type="search"
              value={searchInput}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder={t("community.search.placeholder")}
              className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isConfigured || !isOnline}
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t("community.search.submit")}
            </button>
            {searchInput ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  void runPeopleSearch("");
                }}
                className="inline-flex min-h-9 items-center justify-center rounded-md px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                {t("community.search.clear")}
              </button>
            ) : null}
          </form>
        </div>

        {!isConfigured ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-4 text-sm text-[var(--text-primary)]"
          >
            <p className="font-semibold">{t("authScreen.supabaseSetupPending")}</p>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
              {t("messages.set")}{" "}
              <code className="font-mono text-xs text-[var(--text-primary)]">
                NEXT_PUBLIC_SUPABASE_URL
              </code>{" "}
              e{" "}
              <code className="font-mono text-xs text-[var(--text-primary)]">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>{" "}
              em{" "}
              <code className="font-mono text-xs text-[var(--text-primary)]">
                .env.local
              </code>{" "}
              {t("communityHub.toLoadCommunityProfilesAndProjects")}
            </p>
          </div>
        ) : null}

        {socialError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-3 text-xs font-medium text-[var(--text-primary)] sm:text-sm"
          >
            <p className="min-w-0 flex-1">{socialError}</p>
            <button
              type="button"
              onClick={() => {
                void reloadFriendshipsAndFeed();
                void runPeopleSearch(searchInput);
              }}
              disabled={!isConfigured || !isOnline}
              className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              {t("community.retry")}
            </button>
          </div>
        ) : null}
      </section>

      {initialLoading || isAuthLoading ? (
        <SkeletonList
          count={4}
          label={t("community.loading")}
        />
      ) : activeTab === "friends" && userId ? (
        <FriendActivityFeed userId={userId} onFindPeople={() => setActiveTab("people")} />
      ) : activeTab === "feed" ? (
        <section aria-label={t("community.feed.label")} className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleFeedScopeChange("all")}
                className={`min-h-8 rounded-md border px-3 py-1 font-mono text-xs font-medium transition-colors ${
                  feedScope === "all"
                    ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t("community.feed.all")}
              </button>
              <button
                type="button"
                onClick={() => handleFeedScopeChange("friends")}
                disabled={!userId}
                className={`min-h-8 rounded-md border px-3 py-1 font-mono text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  feedScope === "friends"
                    ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t("community.feed.friendsOnly")}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="codit-feed-sort" className="sr-only">
                {t("community.feed.sort")}
              </label>
              <select
                id="codit-feed-sort"
                value={feedSort}
                onChange={(event) =>
                  handleFeedSortChange(event.target.value as CommunityFeedSort)
                }
                className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
              >
                <option value="recent">{t("community.feed.recent")}</option>
                <option value="most_liked">{t("community.feed.mostLiked")}</option>
              </select>

              <label htmlFor="codit-feed-language" className="sr-only">
                {t("community.feed.language")}
              </label>
              <select
                id="codit-feed-language"
                value={feedLanguage}
                onChange={(event) =>
                  handleFeedLanguageChange(
                    event.target.value as SandboxLanguage | "all",
                  )
                }
                className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
              >
                <option value="all">{t("community.feed.allLanguages")}</option>
                {Object.entries(SANDBOX_LANGUAGE_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>

              <label htmlFor="codit-feed-filter" className="sr-only">
                {t("community.feed.filterLabel")}
              </label>
              <input
                id="codit-feed-filter"
                type="search"
                value={feedTextFilter}
                onChange={(event) => {
                  const nextFilter = event.target.value;
                  setFeedTextFilter(nextFilter);
                  feedTextFilterRef.current = nextFilter;
                  // Busca no servidor (não só na página já carregada).
                  if (feedSearchTimerRef.current !== null) {
                    clearTimeout(feedSearchTimerRef.current);
                  }
                  feedSearchTimerRef.current = setTimeout(() => {
                    feedSearchTimerRef.current = null;
                    void reloadFeed(feedScope, feedLanguage, feedSort);
                  }, 350);
                }}
                placeholder={t("community.feed.filterPlaceholder")}
                className="min-h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none sm:w-44"
              />

              <button
                type="button"
                onClick={() => void reloadFeed(feedScope, feedLanguage, feedSort)}
                disabled={feedLoading || !isConfigured || !isOnline}
                className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
              >
                {feedLoading ? t("community.refreshing") : t("community.refresh")}
              </button>
            </div>
          </div>

          {filteredFeedProjects.length === 0 ? (
            <EmptyStateCard
              title={
                feedScope === "friends"
                  ? t("community.empty.friendsTitle")
                  : t("community.empty.filteredTitle")
              }
              description={
                feedScope === "friends"
                  ? t("community.empty.friendsBody")
                  : t("community.empty.filteredBody")
              }
              action={
                feedScope === "friends"
                  ? { label: t("community.empty.findPeople"), onClick: () => setActiveTab("people") }
                  : {
                      label: t("community.empty.clearFilters"),
                      onClick: () => {
                        setFeedTextFilter("");
                        setFeedLanguage("all");
                      },
                    }
              }
              secondaryAction={
                feedScope === "friends"
                  ? { label: t("community.empty.allProjects"), onClick: () => setFeedScope("all") }
                  : { label: t("community.empty.publish"), href: "/projetos" }
              }
            />
          ) : (
            <div className="border-t border-[var(--border-subtle)]">
              {filteredFeedProjects.map((item) => {
                const meta = getLanguageMeta(item.project.primary_language);
                const authorHref = item.author?.username
                  ? `/comunidade/perfil?u=${encodeURIComponent(item.author.username)}`
                  : `/comunidade/perfil?id=${encodeURIComponent(item.project.user_id)}`;

                return (
                  <article
                    key={item.project.id}
                    className="space-y-3 border-b border-[var(--border-subtle)] px-2 py-5 [content-visibility:auto] [contain-intrinsic-size:auto_320px] transition-colors hover:bg-[var(--bg-elevated)]/40 sm:px-3"
                  >
                    {/* Autor e metadados com Nameplate */}
                    <UserNameplateCard
                      compact
                      avatarSize="sm"
                      href={authorHref}
                      userId={item.author?.id}
                      name={item.author?.full_name ?? t("community.studentFallback")}
                      username={item.author?.username}
                      avatarUrl={item.author?.avatar_url}
                      avatarPath={item.author?.avatar_path}
                      badges={item.author?.discord_badges}
                      maxBadges={4}
                      nameplateType={item.author?.nameplate_type}
                      nameplatePreset={item.author?.nameplate_preset}
                      nameplatePath={item.author?.nameplate_path}
                      nameplateImageUrl={item.author?.nameplate_image_url}
                      subtitle={
                        <span className="font-mono text-xs text-[var(--text-muted)]">
                          {item.author?.username
                            ? `@${item.author.username} · `
                            : ""}
                          {formatDatePtBr(item.project.updated_at)}
                        </span>
                      }
                      metaRight={
                        <LanguageBadge
                          language={item.project.primary_language}
                          size="xs"
                        />
                      }
                    />

                    {/* Título e descrição */}
                    <div className="space-y-1">
                      <h2 className="font-display text-base font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                        <button
                          type="button"
                          onClick={() => setSelectedProject(item)}
                          className="text-left transition-colors hover:text-[var(--accent-primary)]"
                        >
                          {item.project.title}
                        </button>
                      </h2>
                      {item.project.description ? (
                        <p className="line-clamp-2 max-w-[72ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                          {item.project.description}
                        </p>
                      ) : null}
                    </div>

                    {/* Único destaque visual: bloco de preview/código clonável */}
                    <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)]">
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)]">
                        <span className="truncate text-[var(--text-primary)]">
                          {meta.fileName}
                        </span>
                        <span className="shrink-0">
                          {t(SANDBOX_VISIBILITY_LABEL_KEYS[item.project.visibility])}
                        </span>
                      </div>
                      <pre className="max-h-28 overflow-x-auto px-3 py-2.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                        <code>
                          {item.project.source_code || t("community.noCode")}
                        </code>
                      </pre>
                    </div>

                    {/* Ações alinhadas à esquerda em font-mono text-xs, sem botões coloridos */}
                    <div className="flex flex-wrap items-center gap-4 pt-0.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => setSelectedProject(item)}
                        className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-xs transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] ${
                          item.likedByViewer
                            ? "text-[var(--accent-primary)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <span aria-hidden="true">
                          {item.likedByViewer ? "♥" : "♡"}
                        </span>
                        <span>{t("community.like", { count: item.likesCount })}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedProject(item)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <span>{t("community.comment", { count: item.commentsCount })}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSelectedProject(item)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                      >
                        <span>{t("community.clone")}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
              {hasMoreFeed ? (
                <div className="flex justify-center pt-5">
                  <button
                    type="button"
                    onClick={() => void handleLoadMoreFeed()}
                    disabled={loadingMoreFeed || !isOnline}
                    className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loadingMoreFeed ? t("community.loadingMore") : t("community.loadMore")}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : (
        <section aria-label={t("community.people.label")} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-xs text-[var(--text-secondary)]">
              {searchInput.trim()
                ? t("community.people.results", { query: searchInput.trim() })
                : t("community.people.recent")}
            </p>
            <button
              type="button"
              onClick={() => void runPeopleSearch(searchInput)}
              disabled={peopleLoading || !isConfigured || !isOnline}
              className="min-h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              {peopleLoading ? t("community.people.searching") : t("community.people.refresh")}
            </button>
          </div>

          {peopleResults.length === 0 ? (
            <EmptyStateCard
              title={t("community.people.emptyTitle")}
              description={t("community.people.emptyBody")}
            />
          ) : (
            <div className="border-t border-[var(--border-subtle)]">
              {peopleResults.map((person) => {
                const relation = resolveRelationStatus(
                  userId,
                  person.id,
                  friendshipsBundle.raw,
                );
                const profileHref = `/comunidade/perfil?u=${encodeURIComponent(person.username)}`;

                return (
                  <article
                    key={person.id}
                    className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-2 py-5 [content-visibility:auto] [contain-intrinsic-size:auto_140px] transition-colors hover:bg-[var(--bg-elevated)]/40 sm:flex-row sm:items-start sm:justify-between sm:px-3"
                  >
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <UserNameplateCard
                        href={profileHref}
                        userId={person.id}
                        name={person.full_name}
                        username={person.username}
                        avatarUrl={person.avatar_url}
                        avatarPath={person.avatar_path}
                        avatarSize="md"
                        badges={person.discord_badges}
                        maxBadges={5}
                        nameplateType={person.nameplate_type}
                        nameplatePreset={person.nameplate_preset}
                        nameplatePath={person.nameplate_path}
                        nameplateImageUrl={person.nameplate_image_url}
                        subtitle={
                          person.headline ? (
                            <span>
                              <span className="font-mono text-[var(--text-muted)]">
                                @{person.username}
                              </span>
                              {" · "}
                              {person.headline}
                            </span>
                          ) : (
                            <span className="font-mono text-[var(--text-muted)]">
                              @{person.username}
                            </span>
                          )
                        }
                      />
                      {person.bio ? (
                        <p className="line-clamp-2 max-w-[64ch] pl-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                          {person.bio}
                        </p>
                      ) : null}

                      {person.skills.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pl-12">
                          {person.skills.slice(0, 4).map((skill) => {
                            const matchedLang = findLanguageForSkill(skill);
                            return (
                              <span
                                key={skill}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                              >
                                {matchedLang ? (
                                  <LanguageIcon
                                    language={matchedLang}
                                    size={12}
                                  />
                                ) : null}
                                <span>{skill}</span>
                              </span>
                            );
                          })}
                          {person.skills.length > 4 ? (
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              +{person.skills.length - 4}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 pl-12 sm:pl-0">
                      <Link
                        href={profileHref}
                        className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
                      >
                        {t("community.people.viewProfile")}
                      </Link>
                      <FriendshipActionButton
                        viewerId={userId}
                        targetUserId={person.id}
                        relation={relation}
                        isOnline={isOnline}
                        onChanged={async () => {
                          await reloadFriendshipsAndFeed();
                          emitFriendshipsChanged();
                        }}
                        onError={setSocialError}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {selectedProject ? (
        <ProjectViewerModal
          key={selectedProject.project.id}
          item={selectedProject}
          viewerId={userId}
          isOnline={isOnline}
          onClose={() => setSelectedProject(null)}
          onProjectMetaChange={handleProjectMetaChange}
        />
      ) : null}
    </main>
  );
}

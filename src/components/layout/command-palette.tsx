"use client";

import { useRouter } from "next/navigation";
import { isWrappedSeason } from "@/modules/sharing/year-slides";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/use-dialog-a11y";
import { PRIMARY_NAV_ITEMS } from "@/lib/navigation";
import { emitOpenFriendshipsDrawer } from "@/lib/social-events";
import { openChatWallpaperSettings } from "@/modules/messaging/chat-wallpaper-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  PublicProfileRow,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  listPublishedTracksWithProgress,
  type TrackWithLessonsAndProgress,
} from "@/modules/learning/learning-service";
import { getLanguageMeta } from "@/modules/sandbox/language-catalog";
import { listUserSandboxProjects } from "@/modules/sandbox/sandbox-project-service";
import { searchCommunityUsers } from "@/modules/social/social-service";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { translate, translateForScreen } from "@/modules/i18n/i18n-service";

export interface CommandRouteItem {
  id: string;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  href: string;
  keywords: readonly string[];
  /** Destino que só funciona com conta: some da paleta para visitante (UX-10). */
  requiresAuth?: boolean;
}

const AUTH_ONLY_HREFS = new Set(["/mensagens", "/conta#security"]);

/** Retrospectiva anual: só entra na paleta de 1/dez a 31/jan, com conta. */
const WRAPPED_ROUTE_ITEM: CommandRouteItem = {
  id: "route:/retrospectiva",
  labelKey: "commandPalette.yourYearOnCodit",
  descriptionKey: "commandPalette.aLookBackAtYourYear",
  href: "/retrospectiva",
  keywords: ["retrospectiva", "ano", "wrapped", "resumo", "estatisticas"],
  requiresAuth: true,
};

export const COMMAND_ROUTE_ITEMS: readonly CommandRouteItem[] = [
  ...PRIMARY_NAV_ITEMS.map((item) => ({
    id: `route:${item.href}`,
    labelKey: item.labelKey,
    descriptionKey: item.descriptionKey,
    href: item.href,
    keywords: [],
    requiresAuth: AUTH_ONLY_HREFS.has(item.href),
  })),
  {
    id: "route:/demo",
    labelKey: "commandPalette.studioDemo",
    descriptionKey: "commandPalette.writeAndRunCodeWithoutAn",
    href: "/demo",
    keywords: ["demo", "demonstracao", "experimentar", "testar", "exemplo", "try"],
  },
  {
    id: "route:/privacidade",
    labelKey: "auth.termsLink",
    descriptionKey: "commandPalette.privacyPolicyAndAccountRights",
    href: "/privacidade",
    keywords: ["privacidade", "lgpd", "dados"],
  },
  {
    id: "route:/termos",
    labelKey: "nav.route.terms",
    descriptionKey: "commandPalette.rulesOfUseConductAndPublished",
    href: "/termos",
    keywords: ["termos", "regras", "uso", "conduta"],
  },
  {
    id: "route:/advento",
    labelKey: "today.advent.title",
    descriptionKey: "commandPalette.oneChallengeADayDecember1",
    href: "/advento",
    keywords: ["advento", "natal", "dezembro", "desafio", "calendario", "advent"],
  },
];

export interface ShortcutHelpEntry {
  keys: readonly string[];
  description: TranslationKey;
}

export interface ShortcutHelpGroup {
  id: string;
  title: TranslationKey;
  items: readonly ShortcutHelpEntry[];
}

export const KEYBOARD_SHORTCUT_GROUPS: readonly ShortcutHelpGroup[] = [
  {
    id: "general",
    title: "commandPalette.general",
    items: [
      {
        keys: ["Ctrl", "K"],
        description: "commandPalette.openOrCloseTheCommandPalette",
      },
      { keys: ["?"], description: "commandPalette.openKeyboardShortcutHelp" },
      {
        keys: ["Ctrl", "/"],
        description: "commandPalette.toggleKeyboardShortcutHelp",
      },
      { keys: ["Esc"], description: "commandPalette.closeTheOpenPaletteDialogOr" },
    ],
  },
  {
    id: "palette",
    title: "commandPalette.commandPalette",
    items: [
      { keys: ["↑", "↓"], description: "commandPalette.moveSelectionBetweenResults" },
      {
        keys: ["Enter"],
        description: "commandPalette.openTheSelectedRoutePersonOr",
      },
      { keys: ["@"], description: "commandPalette.searchCommunityMembersByHandle" },
      {
        keys: ["Tab"],
        description: "commandPalette.moveBetweenControlsInsideTheDialog",
      },
    ],
  },
  {
    id: "studio",
    title: "commandPalette.projectStudio",
    items: [
      { keys: ["Ctrl", "Enter"], description: "commandPalette.runCodeInTheSandbox" },
      {
        keys: ["Shift", "Alt", "F"],
        description: "commandPalette.formatFileWithPrettier",
      },
      { keys: ["Ctrl", "S"], description: "studio.save.create" },
      { keys: ["Ctrl", "P"], description: "commandPalette.findFile" },
      { keys: ["Ctrl", "F"], description: "commandPalette.findInFile" },
      { keys: ["F5"], description: "commandPalette.runCode" },
      {
        keys: ["Ctrl", "B"],
        description: "commandPalette.showOrHideTheSidebar",
      },
      { keys: ["Ctrl", "J"], description: "commandPalette.showOrHideTheOutputPanel" },
      { keys: ["Ctrl", "W"], description: "commandPalette.closeTab" },
      {
        keys: ["Ctrl", "/"],
        description: "commandPalette.commentLineWithTheCursorIn",
      },
      { keys: ["Alt", "↑/↓"], description: "commandPalette.moveLine" },
      { keys: ["Ctrl", "D"], description: "commandPalette.selectNextOccurrence" },
      { keys: ["F11"], description: "commandPalette.fullScreenAlsoCtrlShiftF" },
      { keys: ["F6"], description: "commandPalette.leaveTheTerminalDesktop" },
    ],
  },
];

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export {
  isCommandPaletteShortcut,
  isEditableKeyboardTarget,
  isShortcutsHelpShortcut,
} from "@/components/layout/command-palette-shortcuts";

export function filterCommandRoutes(
  query: string,
  routes: readonly CommandRouteItem[] = COMMAND_ROUTE_ITEMS,
): CommandRouteItem[] {
  const trimmed = query.trim();
  if (trimmed.startsWith("@")) {
    return [];
  }
  const normalized = normalizeSearchText(trimmed);
  if (!normalized) {
    return [...routes];
  }
  return routes.filter((route) => {
    const haystack = normalizeSearchText(
      [
        // Quem usa em inglês também acha pelo nome em português, e vice-versa.
        ...(["pt-BR", "en"] as const).flatMap((locale) => [
          translate(locale, route.labelKey),
          translate(locale, route.descriptionKey),
        ]),
        route.href,
        ...route.keywords,
      ].join(" "),
    );
    return haystack.includes(normalized);
  });
}

export interface LearningSearchEntry {
  id: string;
  kind: "track" | "lesson";
  label: string;
  subtitle: string;
  href: string;
}

/** Busca trilhas e lições por título, resumo, slug e linguagem (UX-08). */
export function filterLearningEntries(
  tracks: readonly TrackWithLessonsAndProgress[],
  query: string,
  limit = 6,
): LearningSearchEntry[] {
  const normalized = normalizeSearchText(query);
  if (!normalized || query.trim().startsWith("@")) {
    return [];
  }
  const matches: LearningSearchEntry[] = [];
  for (const { track, lessons } of tracks) {
    const trackText = normalizeSearchText(
      `${track.title} ${track.slug} ${track.description ?? ""}`,
    );
    if (trackText.includes(normalized)) {
      matches.push({
        id: `track:${track.id}`,
        kind: "track",
        label: track.title,
        subtitle: translateForScreen("commandPalette.trackCountLessons", { count: lessons.length }),
        href: `/trilhas?trilha=${encodeURIComponent(track.slug)}`,
      });
    }
  }
  for (const { track, lessons } of tracks) {
    for (const { lesson } of lessons) {
      const lessonText = normalizeSearchText(
        `${lesson.title} ${lesson.slug} ${lesson.summary ?? ""} ${track.title}`,
      );
      if (lessonText.includes(normalized)) {
        matches.push({
          id: `lesson:${lesson.id}`,
          kind: "lesson",
          label: lesson.title,
          subtitle: translateForScreen("commandPalette.lessonTrack", { track: track.title }),
          href: `/trilhas/licao?slug=${encodeURIComponent(lesson.slug)}`,
        });
      }
    }
  }
  return matches.slice(0, limit);
}

export function filterRecentProjects(
  projects: readonly SandboxProjectRow[],
  query: string,
  limit = 5,
): SandboxProjectRow[] {
  const trimmed = query.trim();
  if (trimmed.startsWith("@")) {
    return [];
  }
  const normalized = normalizeSearchText(trimmed);
  const matched = normalized
    ? projects.filter((project) => {
        const lang = getLanguageMeta(project.primary_language).label;
        const haystack = normalizeSearchText(
          `${project.title} ${project.description ?? ""} ${lang}`,
        );
        return haystack.includes(normalized);
      })
    : projects;
  return matched.slice(0, limit);
}

type PaletteEntry = {
  id: string;
  group: "learning" | "routes" | "projects" | "users" | "actions";
  label: string;
  subtitle: string;
  badge?: string;
  onSelect: () => void;
};

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shortcutsOpen: boolean;
  onShortcutsOpenChange: (open: boolean) => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  shortcutsOpen,
  onShortcutsOpenChange,
}: CommandPaletteProps) {
  const router = useRouter();
  const isOnline = useIsOnline();
  const { user, isAdmin, isConfigured } = useAuth();
  const userId = user?.id ?? null;

  const paletteRef = useRef<HTMLDivElement | null>(null);
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shortcutsRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [recentProjects, setRecentProjects] = useState<SandboxProjectRow[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  const [learningTracks, setLearningTracks] = useState<
    TrackWithLessonsAndProgress[]
  >([]);
  const [userResults, setUserResults] = useState<PublicProfileRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const closePalette = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  const closeShortcuts = useCallback(() => {
    onShortcutsOpenChange(false);
  }, [onShortcutsOpenChange]);

  useDialogA11y({
    open,
    containerRef: paletteRef,
    onClose: closePalette,
    initialFocusRef: inputRef,
  });

  useDialogA11y({
    open: shortcutsOpen,
    containerRef: shortcutsRef,
    onClose: closeShortcuts,
  });

  // Os atalhos globais (Ctrl+K e ?) ficam no AppShell: a paleta só carrega ao abrir.

  // Load recent projects when palette opens
  useEffect(() => {
    if (!open || !userId || !isConfigured || !isOnline) {
      return;
    }

    let cancelled = false;

    async function fetchProjects(targetUserId: string) {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }
      setLoadingProjects(true);
      try {
        const items = await listUserSandboxProjects(targetUserId, client);
        if (!cancelled) {
          setRecentProjects(items);
        }
      } catch {
        // Silencioso na paleta para não bloquear navegação por rotas.
      } finally {
        if (!cancelled) {
          setLoadingProjects(false);
        }
      }
    }

    void fetchProjects(userId);
    return () => {
      cancelled = true;
    };
  }, [open, userId, isConfigured, isOnline]);

  // Trilhas e lições publicadas (também para visitante), carregadas uma vez.
  const learningLoaded = learningTracks.length > 0;
  useEffect(() => {
    if (!open || learningLoaded || !isConfigured || !isOnline) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    let cancelled = false;
    listPublishedTracksWithProgress(null, client)
      .then((tracks) => {
        if (!cancelled) setLearningTracks(tracks);
      })
      .catch(() => {
        // Silencioso: a paleta segue navegando por rotas.
      });
    return () => {
      cancelled = true;
    };
  }, [open, learningLoaded, isConfigured, isOnline]);

  // Debounced user search (@handle or 2+ chars)
  const trimmedQuery = query.trim();
  const isHandleQuery = trimmedQuery.startsWith("@");
  const handleTerm = isHandleQuery
    ? trimmedQuery.slice(1).trim()
    : trimmedQuery;
  const shouldSearchUsers =
    open &&
    isConfigured &&
    isOnline &&
    (isHandleQuery ? handleTerm.length >= 1 : handleTerm.length >= 2);

  useEffect(() => {
    if (!shouldSearchUsers) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const client = getSupabaseClient();
      if (!client) {
        return;
      }
      setLoadingUsers(true);
      setUsersError(null);
      try {
        const results = await searchCommunityUsers(
          trimmedQuery,
          { limit: 6 },
          client,
        );
        if (!cancelled) {
          setUserResults(results);
        }
      } catch {
        if (!cancelled) {
          setUsersError(translateForScreen("commandPalette.couldNotSearchForPeopleRight"));
          setUserResults([]);
        }
      } finally {
        if (!cancelled) {
          setLoadingUsers(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [shouldSearchUsers, trimmedQuery]);

  const effectiveUserResults = useMemo(
    () => (shouldSearchUsers ? userResults : []),
    [shouldSearchUsers, userResults],
  );
  const effectiveLoadingUsers = shouldSearchUsers && loadingUsers;
  const effectiveUsersError = shouldSearchUsers ? usersError : null;

  const navigateTo = useCallback(
    (href: string) => {
      onOpenChange(false);
      setQuery("");
      router.push(href);
    },
    [onOpenChange, router],
  );

  const openShortcutsFromPalette = useCallback(() => {
    onOpenChange(false);
    setQuery("");
    onShortcutsOpenChange(true);
  }, [onOpenChange, onShortcutsOpenChange]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];

    // Users section first when query starts with '@'
    if (isHandleQuery && effectiveUserResults.length > 0) {
      for (const profile of effectiveUserResults) {
        list.push({
          id: `user:${profile.id}`,
          group: "users",
          label: `@${profile.username}`,
          subtitle: profile.full_name?.trim() || translateForScreen("commandPalette.communityProfile"),
          badge: translateForScreen("classroom.csvUser"),
          onSelect: () =>
            navigateTo(
              `/comunidade/perfil?u=${encodeURIComponent(profile.username)}`,
            ),
        });
      }
    }

    // Trilhas e lições primeiro: é o que a maioria procura.
    for (const item of filterLearningEntries(learningTracks, query)) {
      list.push({
        id: item.id,
        group: "learning",
        label: item.label,
        subtitle: item.subtitle,
        onSelect: () => navigateTo(item.href),
      });
    }

    // Routes
    const visibleRoutes = userId
      ? [
          ...COMMAND_ROUTE_ITEMS,
          ...(isWrappedSeason(new Date()) ? [WRAPPED_ROUTE_ITEM] : []),
        ]
      : COMMAND_ROUTE_ITEMS.filter((route) => !route.requiresAuth);
    const availableRoutes: readonly CommandRouteItem[] = isAdmin
      ? [
          ...visibleRoutes,
          {
            id: "route:/admin",
            labelKey: "nav.admin",
            descriptionKey: "nav.adminDesc",
            href: "/admin",
            keywords: ["admin", "painel", "emblemas", "badges", "fundador"],
          },
        ]
      : visibleRoutes;
    const matchedRoutes = filterCommandRoutes(query, availableRoutes);
    for (const route of matchedRoutes) {
      list.push({
        id: route.id,
        group: "routes",
        label: t(route.labelKey),
        subtitle: t(route.descriptionKey),
        onSelect: () => navigateTo(route.href),
      });
    }

    // Recent projects
    if (userId) {
      const matchedProjects = filterRecentProjects(recentProjects, query, 5);
      for (const project of matchedProjects) {
        const langMeta = getLanguageMeta(project.primary_language);
        list.push({
          id: `project:${project.id}`,
          group: "projects",
          label: project.title,
          subtitle:
            project.description?.trim() || t("commandPalette.projectInLanguage", { language: langMeta.label }),
          badge: langMeta.label,
          onSelect: () =>
            navigateTo(`/projetos?projeto=${encodeURIComponent(project.id)}`),
        });
      }
    }

    // Users section after routes/projects for general queries
    if (!isHandleQuery && effectiveUserResults.length > 0) {
      for (const profile of effectiveUserResults) {
        list.push({
          id: `user:${profile.id}`,
          group: "users",
          label: `@${profile.username}`,
          subtitle: profile.full_name?.trim() || translateForScreen("commandPalette.communityProfile"),
          badge: translateForScreen("classroom.csvUser"),
          onSelect: () =>
            navigateTo(
              `/comunidade/perfil?u=${encodeURIComponent(profile.username)}`,
            ),
        });
      }
    }

    // Quick actions
    if (!isHandleQuery) {
      const normalized = normalizeSearchText(query);
      const actions: Array<{
        id: string;
        label: string;
        subtitle: string;
        badge: string;
        keywords: string;
        onSelect: () => void;
      }> = [
        ...(userId
          ? [
              {
                id: "action:friends",
          label: translateForScreen("commandPalette.openFriends"),
          subtitle: translateForScreen("commandPalette.seeFriendsAndPendingRequests"),
          badge: translateForScreen("commandPalette.action"),
          keywords: "amigos amizades solicitacoes contatos",
                onSelect: () => {
                  onOpenChange(false);
                  setQuery("");
                  emitOpenFriendshipsDrawer();
                },
              },
              {
                id: "action:chat-wallpaper",
                label: t("chat.wallpaper.titleGlobal"),
                subtitle: t("chat.wallpaper.settingsHint"),
                badge: translateForScreen("commandPalette.action"),
                keywords: "papel de parede fundo plano conversas chat mensagens wallpaper",
                onSelect: () => {
                  onOpenChange(false);
                  setQuery("");
                  openChatWallpaperSettings();
                },
              },
            ]
          : []),
        {
          id: "action:shortcuts",
          label: translateForScreen("command.shortcutsTitle"),
          subtitle: translateForScreen("commandPalette.seeEveryShortcutAvailableInCodit"),
          badge: "?",
          keywords: "atalhos teclado ajuda comandos shortcuts",
          onSelect: openShortcutsFromPalette,
        },
      ];

      for (const action of actions) {
        if (
          !normalized ||
          normalizeSearchText(
            `${action.label} ${action.subtitle} ${action.keywords}`,
          ).includes(normalized)
        ) {
          list.push({
            id: action.id,
            group: "actions",
            label: action.label,
            subtitle: action.subtitle,
            badge: action.badge,
            onSelect: action.onSelect,
          });
        }
      }
    }

    return list;
  }, [
    isAdmin,
    isHandleQuery,
    learningTracks,
    navigateTo,
    onOpenChange,
    openShortcutsFromPalette,
    query,
    recentProjects,
    userId,
    effectiveUserResults,
    t,
  ]);

  const effectiveIndex =
    entries.length === 0 ? -1 : Math.min(selectedIndex, entries.length - 1);
  const activeEntry =
    effectiveIndex >= 0 ? (entries[effectiveIndex] ?? null) : null;

  useEffect(() => {
    if (!open || !activeEntry) {
      return;
    }
    const el = itemRefs.current.get(activeEntry.id);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeEntry]);

  function handleQueryChange(nextValue: string) {
    setQuery(nextValue);
    setSelectedIndex(0);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (entries.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % entries.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + entries.length) % entries.length);
      return;
    }

    if (event.key === "Enter" && activeEntry) {
      event.preventDefault();
      activeEntry.onSelect();
    }
  }

  const groupedSections = useMemo(() => {
    const groupOrder: Array<{
      key: PaletteEntry["group"];
      title: string;
    }> = isHandleQuery
      ? [{ key: "users", title: t("command.section.people") }]
      : [
          { key: "learning", title: t("command.section.learning") },
          { key: "routes", title: t("command.section.navigation") },
          { key: "projects", title: t("command.section.projects") },
          { key: "users", title: t("command.section.people") },
          { key: "actions", title: t("command.section.actions") },
        ];

    return groupOrder
      .map((section) => ({
        ...section,
        items: entries
          .map((entry, flatIndex) => ({ entry, flatIndex }))
          .filter(({ entry }) => entry.group === section.key),
      }))
      .filter((section) => section.items.length > 0);
  }, [entries, isHandleQuery, t]);

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closePalette();
            }
          }}
        >
          <div
            ref={paletteRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="command-palette-title"
            className="flex max-h-[72dvh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
          >
            <h2 id="command-palette-title" className="sr-only">
              {t("commandPalette.commandPalette")}
            </h2>

            <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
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
                className="shrink-0 text-[var(--text-muted)]"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(event) => handleQueryChange(event.target.value)}
                onKeyDown={handleInputKeyDown}
                role="combobox"
                aria-expanded="true"
                aria-controls="command-palette-list"
                aria-autocomplete="list"
                aria-activedescendant={
                  activeEntry ? `cmd-opt-${activeEntry.id}` : undefined
                }
                placeholder={t("command.placeholder")}
                className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => handleQueryChange("")}
                  className="rounded-md px-1.5 py-0.5 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  {t("community.search.clear")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={closePalette}
                aria-label={t("commandPalette.closeCommandPalette")}
                className="rounded-md border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                Esc
              </button>
            </div>

            <div
              id="command-palette-list"
              role="listbox"
              aria-label={t("commandPalette.commandPaletteResults")}
              className="flex-1 overflow-y-auto p-2"
            >
              {isHandleQuery && !isOnline ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
                  {t("commandPalette.searchingByUsernameIsUnavailableOffline")}
                </p>
              ) : isHandleQuery && handleTerm.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
                  {t("commandPalette.typeAnUsernameOrNameTo")}
                </p>
              ) : effectiveLoadingUsers && isHandleQuery ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
                  {t("commandPalette.searchingPeople")}
                </p>
              ) : effectiveUsersError && isHandleQuery ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
                  {effectiveUsersError}
                </p>
              ) : groupedSections.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
                  {t("commandPalette.noResultsFoundFor")}{trimmedQuery}&rdquo;.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {groupedSections.map((section) => (
                    <div
                      key={section.key}
                      role="group"
                      aria-label={section.title}
                    >
                      <div className="px-2.5 pb-1 text-xs font-medium text-[var(--text-muted)]">
                        {section.title}
                      </div>
                      <div className="space-y-0.5">
                        {section.items.map(({ entry, flatIndex }) => {
                          const selected = flatIndex === effectiveIndex;
                          return (
                            <button
                              key={entry.id}
                              id={`cmd-opt-${entry.id}`}
                              ref={(node) => {
                                if (node) {
                                  itemRefs.current.set(entry.id, node);
                                } else {
                                  itemRefs.current.delete(entry.id);
                                }
                              }}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onMouseEnter={() => setSelectedIndex(flatIndex)}
                              onClick={entry.onSelect}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                                selected
                                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                                  : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                              }`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">
                                  {entry.label}
                                </span>
                                <span
                                  className={`block truncate text-xs ${
                                    selected
                                      ? "text-[var(--accent-primary)]/80"
                                      : "text-[var(--text-muted)]"
                                  }`}
                                >
                                  {entry.subtitle}
                                </span>
                              </span>
                              {entry.badge ? (
                                <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                                  {entry.badge}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {loadingProjects && !isHandleQuery && userId ? (
                <p className="px-2.5 pt-2 text-xs text-[var(--text-muted)]">
                  {t("commandPalette.loadingRecentProjects")}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
              <div className="flex items-center gap-3">
                <span>
                  <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono">
                    ↑↓
                  </kbd>{" "}
                  navegar
                </span>
                <span>
                  <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono">
                    Enter
                  </kbd>{" "}
                  {t("commandPalette.openHint")}
                </span>
                <span>
                  <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 font-mono">
                    @
                  </kbd>{" "}
                  {t("commandPalette.people")}
                </span>
              </div>
              <button
                type="button"
                onClick={openShortcutsFromPalette}
                className="rounded px-1.5 py-0.5 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                {t("commandPalette.shortcuts")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {shortcutsOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeShortcuts();
            }
          }}
        >
          <div
            ref={shortcutsRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="keyboard-shortcuts-title"
            className="flex max-h-[82dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div>
                <h2
                  id="keyboard-shortcuts-title"
                  className="font-display text-base font-semibold text-[var(--text-primary)]"
                >
                  {t("command.shortcutsTitle")}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {t("commandPalette.getAroundCoditWithoutLeavingThe")}
                </p>
              </div>
              <button
                type="button"
                onClick={closeShortcuts}
                aria-label={t("commandPalette.closeShortcutHelp")}
                className="rounded-md border border-[var(--border-subtle)] px-2 py-1 font-mono text-xs text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                Esc
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {KEYBOARD_SHORTCUT_GROUPS.map((group) => (
                <section key={group.id} aria-label={t(group.title)}>
                  <h3 className="mb-2 text-xs font-medium text-[var(--text-muted)]">
                    {t(group.title)}
                  </h3>
                  <ul className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40">
                    {group.items.map((item) => (
                      <li
                        key={t(item.description)}
                        className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm"
                      >
                        <span className="text-[var(--text-primary)]">
                          {t(item.description)}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {item.keys.map((keyLabel) => (
                            <kbd
                              key={keyLabel}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]"
                            >
                              {keyLabel}
                            </kbd>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  closeShortcuts();
                  onOpenChange(true);
                }}
                className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                {t("commandPalette.openPaletteCtrlK")}
              </button>
              <button
                type="button"
                onClick={closeShortcuts}
                className="rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--accent-primary-fg)] hover:opacity-95"
              >
                {t("common.close")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

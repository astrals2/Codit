"use client";

import Link from "next/link";
import {
  CompeteSignInGate,
  PracticeSignInGate,
  ProgressSignInGate,
} from "@/components/learning/learning-tab-gates";
import { getLessonLanguageMeta } from "@/modules/learning/lesson-language-meta";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { OctopyBadge } from "@/components/brand/octopy-badge";
import { CodeDuelPanel } from "@/components/learning/code-duel-panel";
import { LeaguePanel } from "@/components/gamification/league-panel";
import { PairStreakCard } from "@/components/gamification/pair-streak-card";
import { ConceptMasteryPanel } from "@/components/learning/concept-mastery-panel";
import { LearningAnalyticsDrawer } from "@/components/learning/learning-analytics-drawer";
import { LearningPath } from "@/components/learning/learning-path";
import {
  QuickPracticeModal,
  type QuickPracticeTarget,
} from "@/components/learning/quick-practice-modal";
import { FirstStepsCard } from "@/components/onboarding/first-steps-card";
import { UserAvatar } from "@/components/social/user-avatar";
import { EmptyStateCard } from "@/components/ui/empty-state-card";
import { SkeletonList } from "@/components/ui/skeleton";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getBadgeMeta } from "@/modules/learning/learning-schemas";
import { effectiveStreak } from "@/modules/learning/study-day";
import { ErrorJournal, FlashReviewEntry } from "@/components/learning/practice-plus";
import { pickStuckLessons } from "@/modules/roadmap/practice";
import { getMyStreakFreezes } from "@/modules/roadmap/roadmap-service";
import type {
  FriendsWeeklyXpRankingRow,
  LearningAnalyticsSummaryRpcResult,
  LessonReviewRow,
} from "@/lib/supabase/database.types";
import {
  getFriendsWeeklyXpRanking,
  getLearningAnalyticsSummary,
  listPublishedTracksWithProgress,
  pickContinueLearningTarget,
  type TrackWithLessonsAndProgress,
} from "@/modules/learning/learning-service";
import {
  buildDueReviewQueue,
  getDailyChallenge,
  listUserLessonReviews,
  type DailyChallengeBundle,
} from "@/modules/learning/review-service";
import { formatNextReviewLabel } from "@/modules/learning/spaced-repetition";
import {
  buildGuestUnlockMap,
  fetchTrackUnlockMap,
  learningAuthHref,
  sortTutorialFirst,
  type TrackUnlockMap,
} from "@/modules/learning/track-unlock";

type LearningTab = "path" | "practice" | "compete" | "progress";

const LEARNING_TABS: readonly { id: LearningTab; labelKey: TranslationKey }[] = [
  { id: "path", labelKey: "learning.tabs.path" },
  { id: "practice", labelKey: "learning.tabs.practice" },
  { id: "compete", labelKey: "learning.tabs.compete" },
  { id: "progress", labelKey: "learning.tabs.progress" },
];

/** Aba na URL (`/trilhas?aba=praticar`) para links e notificações. */
const TAB_SLUGS: Record<LearningTab, string> = {
  path: "caminho",
  practice: "praticar",
  compete: "competir",
  progress: "progresso",
};

function subscribeToNothing(): () => void {
  return () => undefined;
}

function tabFromSearch(search: string): LearningTab {
  const params = new URLSearchParams(search);
  if (params.get("duelo")) return "compete";
  const slug = params.get("aba");
  return LEARNING_TABS.find((item) => TAB_SLUGS[item.id] === slug)?.id ?? "path";
}

function LearningTabIcon({ tab }: { tab: LearningTab }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "shrink-0",
  };
  if (tab === "path") {
    return (
      <svg {...props}>
        <circle cx="6" cy="19" r="3" />
        <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
        <circle cx="18" cy="5" r="3" />
      </svg>
    );
  }
  if (tab === "practice") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="12" r="6" />
        <circle cx="12" cy="12" r="2" />
      </svg>
    );
  }
  if (tab === "compete") {
    return (
      <svg {...props}>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="m19 9-5 5-4-4-3 3" />
    </svg>
  );
}

/** Destaca o duelo vindo da notificação (`/trilhas?duelo=<id>`). */
function DuelPanelFromQuery({ userId }: { userId: string }) {
  const searchParams = useSearchParams();
  return (
    <CodeDuelPanel userId={userId} highlightId={searchParams.get("duelo")?.trim() || null} />
  );
}

export function TracksOverview() {
  const {
    user,
    profile,
    isLoading: isAuthLoading,
    isConfigured,
    refreshProfile,
  } = useAuth();
  const { locale, t } = useI18n();
  const [tracks, setTracks] = useState<TrackWithLessonsAndProgress[]>([]);
  const [unlockMap, setUnlockMap] = useState<TrackUnlockMap | null>(null);
  const [friendsRanking, setFriendsRanking] = useState<
    FriendsWeeklyXpRankingRow[]
  >([]);
  const [reviews, setReviews] = useState<LessonReviewRow[]>([]);
  const [dailyChallenge, setDailyChallenge] =
    useState<DailyChallengeBundle | null>(null);
  const [practiceTarget, setPracticeTarget] =
    useState<QuickPracticeTarget | null>(null);
  const [analytics, setAnalytics] =
    useState<LearningAnalyticsSummaryRpcResult | null>(null);
  const [analyticsDrawerOpen, setAnalyticsDrawerOpen] = useState(false);
  const [chosenTab, setChosenTab] = useState<LearningTab | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [streakFreezes, setStreakFreezes] = useState<number | null>(null);

  const userId = user?.id ?? null;

  useEffect(() => {
    const client = getSupabaseClient();
    if (!userId || !client) return;
    let cancelled = false;
    getMyStreakFreezes(userId, client)
      .then((value) => {
        if (!cancelled) setStreakFreezes(value.available);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!isConfigured || isAuthLoading) {
      return;
    }

    let cancelled = false;

    async function load() {
      const client = getSupabaseClient();
      if (!client) {
        if (!cancelled) {
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      try {
        const [
          result,
          analyticsData,
          rankingData,
          reviewsData,
          dailyChallengeData,
          unlockData,
        ] = await Promise.all([
          listPublishedTracksWithProgress(userId, client),
          userId ? getLearningAnalyticsSummary(client) : Promise.resolve(null),
          userId ? getFriendsWeeklyXpRanking(client) : Promise.resolve([]),
          userId ? listUserLessonReviews(userId, client) : Promise.resolve([]),
          userId ? getDailyChallenge(client) : Promise.resolve(null),
          userId ? fetchTrackUnlockMap(client) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setTracks(sortTutorialFirst(result));
        setUnlockMap(
          userId ? unlockData : buildGuestUnlockMap(result.map((item) => item.track)),
        );
        setAnalytics(analyticsData);
        setFriendsRanking(rankingData);
        setReviews(reviewsData);
        setDailyChallenge(dailyChallengeData);
        setErrorMessage(null);
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error
            ? err.message
            : t("learning.loadError"),
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [isAuthLoading, isConfigured, userId, t]);

  const reloadRetentionWidgets = useCallback(async () => {
    if (!userId) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    const [reviewsData, dailyChallengeData] = await Promise.all([
      listUserLessonReviews(userId, client),
      getDailyChallenge(client),
    ]);
    setReviews(reviewsData);
    setDailyChallenge(dailyChallengeData);
    await refreshProfile();
  }, [refreshProfile, userId]);

  const dueReviews = useMemo(
    () => buildDueReviewQueue(reviews, tracks),
    [reviews, tracks],
  );

  const totalCompletedLessons = tracks.reduce(
    (sum, item) => sum + item.completedCount,
    0,
  );
  const continueTarget = useMemo(
    () => pickContinueLearningTarget(tracks),
    [tracks],
  );
  // Abre na aba pedida pela URL; link de duelo (`?duelo=`) cai em Competir.
  const locationSearch = useSyncExternalStore(
    subscribeToNothing,
    () => window.location.search,
    () => "",
  );
  const tab = chosenTab ?? tabFromSearch(locationSearch);

  const selectTab = useCallback((next: LearningTab) => {
    setChosenTab(next);
    const url = new URL(window.location.href);
    if (next === "path") url.searchParams.delete("aba");
    else url.searchParams.set("aba", TAB_SLUGS[next]);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = LEARNING_TABS.findIndex((item) => item.id === tab);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % LEARNING_TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + LEARNING_TABS.length) % LEARNING_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = LEARNING_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = LEARNING_TABS[nextIndex];
    if (!next) return;
    selectTab(next.id);
    document.getElementById(`codit-learning-tab-${next.id}`)?.focus();
  }

  const stuckLessons = useMemo(() => pickStuckLessons(tracks, 3), [tracks]);
  const xpTotal = profile?.xp_total ?? 0;
  const currentStreak = effectiveStreak(profile?.current_streak, profile?.last_activity_date);
  const badges = profile?.badges ?? [];

  const signInPrompt = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
      <div className="flex min-w-0 items-center gap-3">
        <OctopyBadge
          size={32}
          variant="coding"
          className="shrink-0 rounded-md"
        />
        <p className="text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
          Entre na sua conta para salvar progresso, acumular XP, manter sua
          sequência diária e desbloquear badges no perfil.
        </p>
      </div>
      <Link
        href="/auth"
        className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
      >
        Entrar para salvar XP
      </Link>
    </div>
  );

  const practiceCount =
    dueReviews.length + (dailyChallenge && !dailyChallenge.completedToday ? 1 : 0);

  // Trilhas só com conta; depois do login o aluno começa pelo tutorial.
  if (isConfigured && !isAuthLoading && !user) {
    return (
      <main className="w-full px-4 py-8 sm:px-6 lg:px-8">
        <EmptyStateCard
          headingLevel={1}
          title={t("learning.gate.title")}
          description={t("learning.gate.detail")}
          action={{ label: t("learning.gate.cta"), href: learningAuthHref() }}
        />
      </main>
    );
  }

  return (
    <main className="flex w-full flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Cabeçalho: título, sequência e XP sempre à vista */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h1 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] md:text-2xl">
            {t("learning.title")}
          </h1>
          <p className="max-w-[64ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("learning.subtitle")}
          </p>
          {locale === "en" ? (
            <p className="text-xs text-[var(--text-muted)]">
              {t("learning.dbContentNotice")}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user ? (
            <>
              <button
                type="button"
                onClick={() => selectTab("progress")}
                title={t("learning.stats.streak")}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm font-bold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={currentStreak > 0 ? "text-[var(--accent-primary)]" : "text-[var(--text-muted)]"}>
                  <path d="M12 2c.6 3.2 2.4 5 4.2 6.9C18 10.8 19.5 12.7 19.5 15.5A7.5 7.5 0 0 1 4.5 15.5c0-2.3 1-4 2.4-5.5.3 1.6 1.2 2.7 2.4 3.2C9 9 10.4 5.3 12 2Z" />
                </svg>
                <span className="codit-num">{currentStreak}</span>
                <span className="sr-only">{t("learning.stats.streak")}</span>
              </button>
              <button
                type="button"
                onClick={() => selectTab("progress")}
                title={t("learning.stats.xp")}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm font-bold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="text-[var(--status-warning)]">
                  <path d="M13 2 4.1 12.7a.6.6 0 0 0 .5 1h6.4l-1 8.3L18.9 11.3a.6.6 0 0 0-.5-1H12z" />
                </svg>
                <span className="codit-num">{xpTotal}</span>
                <span className="text-xs font-medium text-[var(--text-muted)]">XP</span>
              </button>
            </>
          ) : null}
        </div>
      </header>

      {/* Abas: separa o caminho das práticas, competições e progresso */}
      <div
        role="tablist"
        aria-label={t("learning.tabs.label")}
        onKeyDown={handleTabKeyDown}
        className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
      >
        {LEARNING_TABS.map((item) => {
          const active = tab === item.id;
          const count = item.id === "practice" && user ? practiceCount : 0;
          return (
            <button
              key={item.id}
              id={`codit-learning-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`codit-learning-panel-${item.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(item.id)}
              className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold transition-colors sm:flex-row sm:gap-2 sm:text-sm ${
                active
                  ? "bg-[var(--accent-soft)] text-[var(--accent-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              <LearningTabIcon tab={item.id} />
              <span>{t(item.labelKey)}</span>
              {count > 0 ? (
                <span className="codit-num absolute right-1.5 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--status-error)] px-1 text-[11px] font-bold text-white sm:static sm:h-5 sm:min-w-5">
                  {count > 9 ? "9+" : count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <section
        id={`codit-learning-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`codit-learning-tab-${tab}`}
        className="flex flex-col gap-5"
      >
        {tab === "path" ? (
          <>
            {!user && !isAuthLoading ? signInPrompt : null}
            {!continueTarget && !loading ? (
              <FirstStepsCard completedLessonsCount={totalCompletedLessons} />
            ) : null}

            {!isConfigured ? (
              <EmptyStateCard
                title="Supabase não configurado"
                description="Configure as variáveis do Supabase em .env.local para carregar o catálogo de trilhas."
              />
            ) : loading ? (
              <SkeletonList count={3} label={t("learning.loadingTracks")} />
            ) : errorMessage ? (
              <EmptyStateCard
                title={t("learning.loadError")}
                description={errorMessage}
                action={{
                  label: t("common.retry"),
                  onClick: () => window.location.reload(),
                }}
              />
            ) : tracks.length === 0 ? (
              <EmptyStateCard
                title={t("learning.noTracksTitle")}
                description={t("learning.noTracksDetail")}
              />
            ) : (
              <LearningPath
                tracks={tracks}
                isSignedIn={Boolean(user)}
                unlockMap={unlockMap}
                preferredTrackId={continueTarget?.track.id ?? null}
              />
            )}
          </>
        ) : null}

        {tab === "practice" ? (
          !user ? (
            <>
              <FlashReviewEntry userId={null} tracks={tracks} />
              <PracticeSignInGate />
            </>
          ) : (
            <>
              <FlashReviewEntry userId={userId} tracks={tracks} />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Desafio diário */}
                {dailyChallenge ? (
                  <div className="flex flex-col justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                          {t("learning.dailyChallenge")}
                        </h2>
                        <div className="flex items-center gap-1.5 font-mono text-[11px]">
                          <span className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent-primary)]">
                            +{dailyChallenge.xpBonus} XP
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-medium ${
                              dailyChallenge.completedToday
                                ? "border-[var(--status-success)]/35 bg-[var(--status-success)]/10 text-[var(--status-success)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {dailyChallenge.completedToday
                              ? t("learning.dailyChallengeCompleted")
                              : t("learning.dailyChallengeAvailable")}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm font-medium text-[var(--text-primary)]">
                        {dailyChallenge.lesson.title}
                      </p>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {dailyChallenge.lesson.summary ||
                          t("learning.dailyChallengeFallback")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        {dailyChallenge.trackTitle} ·{" "}
                        {getLessonLanguageMeta(dailyChallenge.lesson.language).label}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPracticeTarget({
                            mode: "daily_challenge",
                            lesson: dailyChallenge.lesson,
                            trackTitle: dailyChallenge.trackTitle,
                            xpBonus: dailyChallenge.xpBonus,
                            completedToday: dailyChallenge.completedToday,
                          })
                        }
                        className="inline-flex min-h-8 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1 font-mono text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                      >
                        {dailyChallenge.completedToday
                          ? t("learning.dailyChallengeAgain")
                          : t("learning.dailyChallengeAction")}
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Fila Revisar hoje */}
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                        {t("learning.reviewToday")}
                      </h2>
                      <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {dueReviews.length}{" "}
                        {dueReviews.length === 1 ? "pendente" : "pendentes"}
                      </span>
                    </div>

                    {dueReviews.length === 0 ? (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {t("learning.reviewEmptyDetail")}
                      </p>
                    ) : (
                      <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                        {dueReviews.slice(0, 4).map((item) => (
                          <li
                            key={item.review.lesson_id}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-[var(--text-primary)] sm:text-sm">
                                {item.lesson.title}
                              </p>
                              <p className="font-mono text-[11px] text-[var(--text-muted)]">
                                {formatNextReviewLabel(item.review.next_review_at)} ·{" "}
                                intervalo {item.review.interval_days}d
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setPracticeTarget({
                                  mode: "review",
                                  lesson: item.lesson,
                                  trackTitle: item.trackTitle,
                                })
                              }
                              className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                            >
                              Revisar
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {dueReviews.length > 4 ? (
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t("learning.reviewMore", { count: dueReviews.length - 4 })}
                    </p>
                  ) : null}
                </div>
              </div>

              {stuckLessons.length > 0 ? (
                <section
                  aria-labelledby="codit-stuck-title"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                >
                  <h2
                    id="codit-stuck-title"
                    className="font-display text-sm font-semibold text-[var(--text-primary)]"
                  >
                    {t("learning.stuck.title")}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t("learning.stuck.subtitle")}
                  </p>
                  <ul className="codit-stagger mt-3 grid gap-2 sm:grid-cols-3">
                    {stuckLessons.map((item, index) => (
                      <li key={item.id} style={{ "--i": index } as React.CSSProperties}>
                        <Link
                          href={`/trilhas/licao?slug=${encodeURIComponent(item.slug)}`}
                          className="block h-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 transition-colors hover:border-[var(--accent-primary)]"
                        >
                          <span className="block truncate text-sm font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-[var(--text-muted)]">
                            {item.trackTitle} ·{" "}
                            <span className="codit-num">
                              {t(item.attempts === 1 ? "learning.stuck.attemptOne" : "learning.stuck.attemptMany", {
                                count: item.attempts,
                              })}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {userId ? (
                <ErrorJournal
                  userId={userId}
                  tracks={tracks}
                  onRetry={(lessonId) => {
                    for (const { track, lessons } of tracks) {
                      const found = lessons.find((item) => item.lesson.id === lessonId);
                      if (found) {
                        setPracticeTarget({ mode: "review", lesson: found.lesson, trackTitle: track.title });
                        return;
                      }
                    }
                  }}
                />
              ) : null}
            </>
          )
        ) : null}

        {tab === "compete" ? (
          !userId ? (
            <CompeteSignInGate />
          ) : (
            <>
              <LeaguePanel />

              <Suspense fallback={<CodeDuelPanel userId={userId} />}>
                <DuelPanelFromQuery userId={userId} />
              </Suspense>

              {friendsRanking.length > 0 ? (
                <section
                  aria-labelledby="codit-friends-weekly-ranking-title"
                  className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                    <div className="min-w-0 space-y-0.5">
                      <h2
                        id="codit-friends-weekly-ranking-title"
                        className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                      >
                        Ranking semanal entre amigos
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)]">
                        XP conquistado nos últimos 7 dias apenas entre você e seus
                        amigos aceitos.
                      </p>
                    </div>
                    <Link
                      href="/comunidade"
                      className="text-xs text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
                    >
                      Gerenciar amigos
                    </Link>
                  </div>

                  <ol className="divide-y divide-[var(--border-subtle)]">
                    {friendsRanking.map((row) => (
                      <li
                        key={row.user_id}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5 ${
                          row.is_self ? "bg-[var(--accent-soft)]/50" : ""
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {row.rank_position}
                          </span>
                          <UserAvatar
                            name={row.full_name}
                            username={row.username}
                            avatarUrl={row.avatar_url}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                href={`/comunidade/perfil?u=${encodeURIComponent(row.username)}`}
                                className="truncate text-sm font-medium text-[var(--text-primary)] hover:underline"
                              >
                                {row.full_name}
                              </Link>
                              {row.is_self ? (
                                <span className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)]">
                                  Você
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                              @{row.username} · {row.current_streak}{" "}
                              {row.current_streak === 1 ? "dia" : "dias"} de sequência
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right font-mono">
                          <p className="text-xs font-semibold text-[var(--text-primary)]">
                            +{row.weekly_xp} XP
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {row.xp_total} total
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  {friendsRanking.length === 1 ? (
                    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30 px-4 py-2.5 text-xs text-[var(--text-secondary)] sm:px-5">
                      Adicione colegas na{" "}
                      <Link
                        href="/comunidade"
                        className="font-medium text-[var(--accent-primary)] hover:underline"
                      >
                        Comunidade
                      </Link>{" "}
                      para comparar seu progresso semanal.
                    </div>
                  ) : null}
                </section>
              ) : (
                <EmptyStateCard
                  title={t("learning.compete.rankingEmptyTitle")}
                  description={t("learning.compete.rankingEmptyDetail")}
                />
              )}
            </>
          )
        ) : null}

        {tab === "progress" ? (
          !user ? (
            <ProgressSignInGate />
          ) : (
            <>
              <section aria-label={t("learning.stats.label")} className="space-y-3">
                <div className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="px-4 py-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("learning.stats.xp")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      {xpTotal} XP
                    </p>
                  </div>
                  <div className="px-4 py-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("learning.stats.streak")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      {t(currentStreak === 1 ? "learning.stats.dayOne" : "learning.stats.dayMany", {
                        count: currentStreak,
                      })}
                    </p>
                    {streakFreezes !== null ? (
                      <p
                        className="mt-0.5 text-[11px] text-[var(--text-muted)]"
                        title={t("learning.freeze.hint")}
                      >
                        {streakFreezes === 0
                          ? t("learning.freeze.none")
                          : t(streakFreezes === 1 ? "learning.freeze.one" : "learning.freeze.many", {
                              count: streakFreezes,
                            })}
                      </p>
                    ) : null}
                  </div>
                  <div className="px-4 py-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("learning.stats.completed")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      {totalCompletedLessons}
                    </p>
                  </div>
                  <div className="px-4 py-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {t("learning.stats.badges")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                      {badges.length}
                    </p>
                  </div>
                </div>

                {badges.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {badges.map((badgeId) => {
                      const meta = getBadgeMeta(badgeId);
                      return (
                        <span
                          key={badgeId}
                          title={meta.description}
                          className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]"
                        >
                          {meta.label}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </section>

              <PairStreakCard />

              {totalCompletedLessons > 0 ? (
                <ConceptMasteryPanel refreshKey={totalCompletedLessons} />
              ) : null}

              {analytics ? (
                <section
                  aria-labelledby="codit-learning-analytics-title"
                  className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                    <div className="min-w-0 space-y-0.5">
                      <h2
                        id="codit-learning-analytics-title"
                        className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
                      >
                        Analytics de Aprendizado (TCC)
                      </h2>
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        Tentativas, tempo de execução, dicas do Octopy e conclusão por
                        lição.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--accent-primary)]">
                        {analytics.completion_rate_percent}% concluído
                      </span>
                      <button
                        type="button"
                        onClick={() => setAnalyticsDrawerOpen(true)}
                        className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                      >
                        Ver funil por lição
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                    <div className="px-4 py-3">
                      <p className="text-xs text-[var(--text-muted)]">
                        Tentativas
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                        {analytics.total_attempts}
                      </p>
                    </div>
                    <div className="px-4 py-3">
                      <p className="text-xs text-[var(--text-muted)]">
                        Aprovações
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--status-success)]">
                        {analytics.passed_attempts}
                      </p>
                    </div>
                    <div className="px-4 py-3">
                      <p className="text-xs text-[var(--text-muted)]">
                        Tempo médio
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                        {analytics.avg_execution_ms}ms
                      </p>
                    </div>
                    <div className="px-4 py-3">
                      <p className="text-xs text-[var(--text-muted)]">
                        Maior dica Octopy
                      </p>
                      <p className="mt-1 font-mono text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                        Nível {analytics.max_hint_level_used}
                      </p>
                    </div>
                  </div>
                </section>
              ) : null}
            </>
          )
        ) : null}
      </section>

      {user ? (
        <LearningAnalyticsDrawer
          isOpen={analyticsDrawerOpen}
          onClose={() => setAnalyticsDrawerOpen(false)}
        />
      ) : null}
      <QuickPracticeModal
        target={practiceTarget}
        onClose={() => setPracticeTarget(null)}
        onCompleted={reloadRetentionWidgets}
      />
    </main>
  );
}

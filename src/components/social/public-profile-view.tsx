"use client";

import {
  ActivityBadge,
  PresenceDot,
} from "@/components/profile/presence-indicators";
import { usePresence } from "@/modules/profiles/presence-store";
import { TitleBadge } from "@/components/profile/titles";
import { useTitle } from "@/modules/profiles/titles";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import {
  LanguageBadge,
  LanguageIcon,
} from "@/components/sandbox/language-icon";
import { BadgeList } from "@/components/social/badge-list";
import { SignInGate } from "@/components/ui/sign-in-gate";
import { FriendshipActionButton } from "@/components/social/friendship-action-button";
import { PairStreakAction } from "@/components/gamification/pair-streak-action";
import { ProjectViewerModal } from "@/components/social/project-viewer-modal";
import { ReportBlockModal } from "@/components/social/report-block-modal";
import { OctopyProfileStatus } from "@/components/social/octopy-profile-status";
import {
  ProfileAvatar,
  ProfileSkillChips,
  ProfileSocialLinks,
} from "@/components/profile/profile-identity";
import { ProfileShareActions } from "@/components/share/profile-share-actions";
import { ProfileCertificates } from "@/components/social/profile-certificates";
import { StudyHeatmap } from "@/components/social/study-heatmap";
import {
  formatDatePtBr,
  SANDBOX_VISIBILITY_LABEL_KEYS,
} from "@/components/social/social-labels";
import {
  emitFriendshipsChanged,
  subscribeFriendshipsChanged,
} from "@/lib/social-events";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  clampBackgroundOpacity,
  computeProfileContentScrimOpacity,
  getProfileFontMeta,
} from "@/modules/profiles/profile-fonts";
import { resolveProfileMediaUrl } from "@/modules/profiles/profile-media-service";
import {
  getAccentThemeMeta,
  getBannerMeta,
  getOctopyCompanionMeta,
} from "@/modules/profiles/profile-themes";
import { getWallpaperPresetMeta } from "@/modules/theme/appearance-catalog";
import {
  PORTFOLIO_SOCIAL_NETWORKS,
  getProfilePortfolio,
  type ProfilePortfolio,
} from "@/modules/profiles/portfolio-service";
import {
  FeaturedRepos,
  OpenToWorkBadge,
} from "@/components/profile/featured-repos";
import {
  computeLanguageBreakdown,
  getLanguageMeta,
} from "@/modules/sandbox/language-catalog";
import { getBadgeMeta } from "@/modules/learning/learning-schemas";
import {
  getPublicProfileBundle,
  mergeSelfPublicProfileFallback,
  type CommunityProjectCard,
  type PublicProfileBundle,
} from "@/modules/social/social-service";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";

function formatMemberSince(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    return translateForScreen("profileHero.recent");
  }
  return new Intl.DateTimeFormat(readScreenLocale(), {
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function toSafeExternalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function PublicProfileView() {
  const searchParams = useSearchParams();
  const usernameParam = searchParams.get("u");
  const userIdParam = searchParams.get("id");
  const targetKey = `${usernameParam ?? ""}::${userIdParam ?? ""}`;

  const isOnline = useIsOnline();
  const { t } = useI18n();
  const {
    user,
    profile: ownProfile,
    isLoading: isAuthLoading,
    isConfigured,
  } = useAuth();
  const viewerId = user?.id ?? null;

  const [bundle, setBundle] = useState<PublicProfileBundle | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [failedBackgroundUrl, setFailedBackgroundUrl] = useState<string | null>(
    null,
  );
  const [selectedProject, setSelectedProject] =
    useState<CommunityProjectCard | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const missingParams = !usernameParam?.trim() && !userIdParam?.trim();
  const isFetchingTarget =
    isConfigured && !isAuthLoading && !missingParams && loadedKey !== targetKey;

  useEffect(() => {
    if (!isConfigured || isAuthLoading || missingParams || !viewerId) {
      return;
    }

    let cancelled = false;

    async function fetchBundle() {
      const client = getSupabaseClient();
      if (!client) {
        await Promise.resolve();
        if (!cancelled) {
          setProfileError(translateForScreen("projects.supabaseClientIsNotConfigured"));
          setLoadedKey(targetKey);
        }
        return;
      }

      try {
        const result = await getPublicProfileBundle(
          { username: usernameParam, userId: userIdParam },
          viewerId,
          client,
        );

        if (cancelled) {
          return;
        }

        setBundle(result);
        setProfileError(null);
        setLoadedKey(targetKey);
      } catch (error) {
        if (cancelled) {
          return;
        }
        setBundle(null);
        setProfileError(
          error instanceof Error
            ? error.message
            : translateForScreen("publicProfile.couldNotLoadThisProfile"),
        );
        setLoadedKey(targetKey);
      }
    }

    void fetchBundle();
    const unsubFriendships = subscribeFriendshipsChanged(() => {
      void fetchBundle();
    });

    return () => {
      cancelled = true;
      unsubFriendships();
    };
  }, [
    isAuthLoading,
    isConfigured,
    missingParams,
    targetKey,
    userIdParam,
    usernameParam,
    viewerId,
  ]);

  const portfolioUserId = bundle?.profile.id ?? null;
  const [portfolioState, setPortfolioState] = useState<{
    userId: string;
    data: ProfilePortfolio;
  } | null>(null);

  useEffect(() => {
    if (!portfolioUserId) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    void getProfilePortfolio(portfolioUserId, client).then((data) => {
      if (!cancelled) setPortfolioState({ userId: portfolioUserId, data });
    });
    return () => {
      cancelled = true;
    };
  }, [portfolioUserId]);

  const portfolio =
    portfolioState && portfolioState.userId === portfolioUserId
      ? portfolioState.data
      : null;
  const portfolioLinks = portfolio
    ? PORTFOLIO_SOCIAL_NETWORKS.flatMap((network) => {
        const href = portfolio.socialLinks[network.id];
        return href ? [{ id: network.id, label: network.label, href }] : [];
      })
    : [];

  async function reloadBundle() {
    if (missingParams) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }

    try {
      const result = await getPublicProfileBundle(
        { username: usernameParam, userId: userIdParam },
        viewerId,
        client,
      );
      setBundle(result);
      setProfileError(null);
    } catch (error) {
      setProfileError(
        error instanceof Error
          ? error.message
          : t("publicProfile.couldNotRefreshThisProfile"),
      );
    }
  }

  async function handleCopyHandle(username: string) {
    try {
      await navigator.clipboard.writeText(`@${username}`);
      setCopiedHandle(true);
      setTimeout(() => setCopiedHandle(false), 2000);
    } catch {
      setProfileError(t("publicProfile.couldNotCopyTheUsername"));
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
    setBundle((current) => {
      if (!current) {
        return current;
      }
      return {
        ...current,
        projects: current.projects.map((item) =>
          item.project.id === projectId ? { ...item, ...patch } : item,
        ),
      };
    });
    setSelectedProject((current) =>
      current && current.project.id === projectId
        ? { ...current, ...patch }
        : current,
    );
  }

  const displayProfile = bundle
    ? mergeSelfPublicProfileFallback(
        bundle.profile,
        bundle.relation.status === "self" ? ownProfile : null,
        bundle.hasPublicCustomizationColumns,
      )
    : null;

  const livePresence = usePresence(displayProfile?.id);
  const activeTitle = useTitle(displayProfile?.active_title_id);

  const banner = displayProfile
    ? getBannerMeta(displayProfile.banner_preset)
    : null;
  const accentTheme = displayProfile
    ? getAccentThemeMeta(displayProfile.accent_theme)
    : null;
  const companion = displayProfile
    ? getOctopyCompanionMeta(displayProfile.octopy_companion)
    : null;
  const profileFont = displayProfile
    ? getProfileFontMeta(displayProfile.profile_font)
    : null;

  const breakdown = bundle
    ? computeLanguageBreakdown(bundle.projects.map((item) => item.project))
    : [];

  const customBannerUrl = resolveProfileMediaUrl(displayProfile?.banner_path);
  const showCustomBanner =
    Boolean(customBannerUrl) && failedBannerUrl !== customBannerUrl;
  const customBackgroundUrl = resolveProfileMediaUrl(
    displayProfile?.background_path,
  );
  const showCustomBackground =
    Boolean(customBackgroundUrl) && failedBackgroundUrl !== customBackgroundUrl;
  const backgroundPreset =
    !showCustomBackground &&
    displayProfile?.background_preset &&
    displayProfile.background_preset !== "none"
      ? getWallpaperPresetMeta(displayProfile.background_preset)
      : null;
  const hasActiveBackground = Boolean(showCustomBackground || backgroundPreset);
  const backgroundOpacity = clampBackgroundOpacity(
    displayProfile?.background_opacity,
    0.25,
  );
  const contentScrimOpacity = computeProfileContentScrimOpacity(
    backgroundOpacity,
    hasActiveBackground,
  );

  const linkedinUrl = toSafeExternalUrl(displayProfile?.linkedin_url);
  const websiteUrl = toSafeExternalUrl(displayProfile?.website_url);

  return (
    <main className="flex w-full flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
        <Link
          href="/comunidade"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
        >
          {t("publicProfile.backToCommunity")}
        </Link>
        <span className="font-mono text-[11px] text-[var(--text-muted)]">
          {t("profileHero.publicProfile")}
        </span>
      </div>

      {!isConfigured ? (
        <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-5 text-sm text-[var(--text-primary)]">
          <p className="font-semibold">{t("publicProfile.supabaseIsNotConfigured")}</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {t("messages.set")} <code className="font-mono text-xs">.env.local</code> {t("publicProfile.toSeePublicProfiles")}
          </p>
        </div>
      ) : missingParams ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <h1 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {t("publicProfile.noProfileSelected")}
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)] sm:text-sm">
            {t("publicProfile.searchForSomeoneBy")}{" "}
            <code className="font-mono text-xs text-[var(--text-primary)]">
              {t("community.handle")}
            </code>{" "}
            {t("publicProfile.inTheCoditCommunityToSee")}
          </p>
          <Link
            href="/comunidade"
            className="mt-4 inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            {t("publicProfile.goToTheCommunity")}
          </Link>
        </div>
      ) : isAuthLoading || (viewerId && isFetchingTarget) ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-12 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)]" />
          <p className="font-mono text-xs text-[var(--text-secondary)]">
            {t("publicProfile.loadingProfile")}
          </p>
        </div>
      ) : !viewerId ? (
        <SignInGate
          headingLevel="h1"
          title={t("gate.profile.title")}
          description={t("gate.profile.detail")}
        />
      ) : profileError ? (
        <div className="space-y-4 rounded-lg border border-[var(--status-error)]/40 bg-[var(--status-error)]/10 p-6 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {profileError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void reloadBundle()}
              disabled={!isOnline}
              className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)] disabled:opacity-60"
            >
              {t("common.retry")}
            </button>
            <Link
              href="/comunidade"
              className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {t("publicProfile.backToSearch")}
            </Link>
          </div>
        </div>
      ) : !bundle ||
        !displayProfile ||
        !banner ||
        !accentTheme ||
        !companion ? (
        <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
          <h1 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {t("publicProfile.profileNotFound")}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] sm:text-sm">
            {t("publicProfile.weFoundNoOneWithThat")}
          </p>
          <Link
            href="/comunidade"
            className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            {t("publicProfile.searchAnotherUsername")}
          </Link>
        </div>
      ) : (
        <>
          {bundle.isBlocked ? (
            <div
              role="status"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]"
            >
              {t("profileCustom.blockedNotice")}
            </div>
          ) : null}

          {/* Perfil público */}
          <section
            aria-labelledby="public-profile-title"
            style={
              {
                ...accentTheme.cssVars,
                "--profile-font-family": profileFont?.fontFamily ?? "inherit",
              } as CSSProperties
            }
            className="codit-profile-font-scope relative min-w-0"
          >
            {/* Faixa superior isolada (banner customizado 3:1 ou preset) */}
            <div
              className={`relative h-44 w-full overflow-hidden rounded-2xl ${showCustomBanner ? "sm:aspect-[18/5] sm:h-auto" : "sm:h-48"} ${banner.gradientClass}`}
            >
              {showCustomBanner && customBannerUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={customBannerUrl}
                  alt=""
                  onError={() => setFailedBannerUrl(customBannerUrl)}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 opacity-60 ${banner.patternClass}`}
                />
              )}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[var(--bg-canvas)] via-transparent to-transparent"
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-20 backdrop-blur-md [mask-image:linear-gradient(to_top,black,transparent)]"
              />
            </div>

            {/* Corpo inferior com background contido + scrim escuro e blur controlado */}
            <div className="codit-rise relative z-10 mx-2 -mt-14 rounded-2xl border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_76%,transparent)] px-4 pb-5 shadow-[0_18px_40px_-20px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:mx-4 sm:px-6 sm:pb-6">
              {hasActiveBackground ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
                >
                  {showCustomBackground && customBackgroundUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={customBackgroundUrl}
                      alt=""
                      onError={() => setFailedBackgroundUrl(customBackgroundUrl)}
                      className="h-full w-full scale-[1.02] object-cover blur-[2px]"
                      style={{ opacity: backgroundOpacity }}
                    />
                  ) : backgroundPreset ? (
                    <div
                      className={`h-full w-full ${backgroundPreset.previewClass}`}
                      style={{ opacity: backgroundOpacity }}
                    />
                  ) : null}
                  <div
                    className="absolute inset-0 backdrop-blur-[6px]"
                    style={{
                      background: `linear-gradient(180deg, color-mix(in srgb, var(--bg-surface) ${Math.max(76, Math.round(contentScrimOpacity * 100))}%, rgba(9, 10, 15, 0.42)) 0%, color-mix(in srgb, var(--bg-surface) ${Math.max(86, Math.round(contentScrimOpacity * 100) + 6)}%, rgba(9, 10, 15, 0.56)) 100%)`,
                    }}
                  />
                </div>
              ) : null}

              <div className="relative z-10">
              <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div className="-mb-1">
                    <ProfileAvatar
                      name={displayProfile.full_name || "Estudante Codit"}
                      username={displayProfile.username}
                      avatarUrl={displayProfile.avatar_url}
                      avatarPath={displayProfile.avatar_path}
                      frame={displayProfile.avatar_frame}
                      dot={<PresenceDot userId={displayProfile.id} size={20} />}
                    />
                  </div>

                  <div className="min-w-0 pb-1 pt-2 sm:pt-16">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1
                        id="public-profile-title"
                        className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-2xl"
                      >
                        {displayProfile.full_name || t("community.studentFallback")}
                      </h1>
                      <BadgeList
                        badges={displayProfile.discord_badges}
                        size="sm"
                      />
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        @{displayProfile.username}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyHandle(displayProfile.username)
                        }
                        className="font-mono text-xs text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
                      >
                        {copiedHandle ? t("community.copied") : t("community.copyHandle")}
                      </button>
                    </div>

                    {activeTitle ? (
                      <div className="mt-2">
                        <TitleBadge title={activeTitle} />
                      </div>
                    ) : null}

                    {displayProfile.headline || portfolio?.openToWork ? (
                      <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        {displayProfile.headline ? (
                          <p className="text-sm text-[var(--text-secondary)]">
                            {displayProfile.headline}
                          </p>
                        ) : null}
                        {portfolio?.openToWork ? <OpenToWorkBadge /> : null}
                      </div>
                    ) : null}
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <OctopyProfileStatus
                        mood={displayProfile.octopy_companion}
                        text={
                          livePresence
                            ? livePresence.text
                            : displayProfile.octopy_status_text
                        }
                        emoji={
                          livePresence
                            ? livePresence.emoji
                            : displayProfile.octopy_status_emoji
                        }
                        gifUrl={displayProfile.octopy_status_gif_url}
                      />
                      {livePresence?.activity ? (
                        <ActivityBadge name={livePresence.activity} kind={livePresence.activityKind} />
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:pb-1">
                  {bundle.relation.status === "self" ? (
                    <Link
                      href="/conta#profile"
                      className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                    >
                      {t("publicProfile.editProfile")}
                    </Link>
                  ) : (
                    <>
                      {bundle.relation.status === "friends" ? (
                        <Link
                          href={`/mensagens?dm=${encodeURIComponent(displayProfile.id)}`}
                          className="inline-flex min-h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
                        >
                          {t("messages.sendMessage")}
                        </Link>
                      ) : null}
                      <FriendshipActionButton
                        viewerId={viewerId}
                        targetUserId={displayProfile.id}
                        relation={bundle.relation}
                        isOnline={isOnline}
                        onChanged={async () => {
                          await reloadBundle();
                          emitFriendshipsChanged();
                        }}
                        onError={setProfileError}
                      />
                      {bundle.relation.status === "friends" ? (
                        <PairStreakAction targetUserId={displayProfile.id} disabled={!isOnline} />
                      ) : null}
                      {viewerId ? (
                        <button
                          type="button"
                          onClick={() => setReportModalOpen(true)}
                          disabled={!isOnline}
                          className="inline-flex min-h-9 items-center justify-center rounded-md px-2.5 py-1.5 font-mono text-xs text-[var(--status-error)] transition-colors hover:bg-[var(--status-error)]/10 disabled:opacity-60"
                        >
                          {t("chat.action.report")}
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>

              {/* Metadados + Bio + Links + Habilidades */}
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-xs text-[var(--text-secondary)]">
                  {displayProfile.location ? (
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                        className="text-[var(--text-muted)]"
                      >
                        <path
                          d="M12 21s-6-5.35-6-10.5a6 6 0 1 1 12 0C18 15.65 12 21 12 21Z"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <circle cx="12" cy="10.5" r="2" fill="currentColor" />
                      </svg>
                      {displayProfile.location}
                    </span>
                  ) : null}

                  <span>
                    {t("profileHero.memberSince")} {formatMemberSince(displayProfile.created_at)}
                  </span>

                </div>

                {displayProfile.bio ? (
                  <p className="max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)]">
                    {displayProfile.bio}
                  </p>
                ) : null}

                <ProfileSocialLinks
                  githubUsername={displayProfile.github_username}
                  linkedinUrl={linkedinUrl}
                  websiteUrl={websiteUrl}
                  extraLinks={portfolioLinks}
                />
                <ProfileSkillChips skills={displayProfile.skills} />
              </div>

              {/* Métricas públicas integradas */}
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5 [&>div]:rounded-xl [&>div]:border [&>div]:border-[var(--border-subtle)] [&>div]:bg-[var(--bg-surface)]">
                <div className="px-3 py-3">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("learning.stats.xp")}
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                    {displayProfile.xp_total ?? 0}
                  </p>
                </div>
                <div className="px-3 py-3">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("learning.stats.streak")}
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                    {displayProfile.current_streak ?? 0}d
                  </p>
                </div>
                <div className="px-3 py-3">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("nav.friends")}
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                    {bundle.friendCount ?? 0}
                  </p>
                </div>
                <div className="px-3 py-3">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("nav.projects")}
                  </p>
                  <p className="mt-1 font-mono text-lg font-semibold text-[var(--text-primary)]">
                    {bundle.projects.length}
                  </p>
                </div>
                <div className="col-span-2 px-3 py-3 sm:col-span-1">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t("liveQuiz.create.tracksLabel")}
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <p className="font-mono text-lg font-semibold text-[var(--text-primary)]">
                      {breakdown.length}
                    </p>
                    {breakdown.length > 0 ? (
                      <div className="flex items-center -space-x-1">
                        {breakdown.slice(0, 4).map((item) => (
                          <LanguageIcon
                            key={item.language}
                            language={item.language}
                            size={15}
                            className="rounded-sm"
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              <ProfileShareActions
                username={displayProfile.username}
                fullName={displayProfile.full_name}
                xp={displayProfile.xp_total ?? 0}
                streak={displayProfile.current_streak ?? 0}
                skills={Array.isArray(displayProfile.skills) ? displayProfile.skills : []}
                isOwnProfile={bundle.relation.status === "self"}
              />

              {(displayProfile.badges?.length ?? 0) > 0 ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {(displayProfile.badges ?? []).map((badgeId) => {
                    const meta = getBadgeMeta(badgeId);
                    return (
                      <span
                        key={badgeId}
                        title={meta.description}
                        className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-xs text-[var(--text-secondary)]"
                      >
                        {meta.label}
                      </span>
                    );
                  })}
                </div>
              ) : null}

              {breakdown.length > 0 ? (
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="text-[var(--text-secondary)]">
                      {t("publicProfile.sharedLanguages")}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {bundle.projects.length}{" "}
                      {bundle.projects.length === 1 ? "projeto" : "projetos"}
                    </span>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    {breakdown.map((item) => (
                      <div
                        key={item.language}
                        title={`${item.meta.label}: ${item.percent}%`}
                        style={{
                          width: `${item.percent}%`,
                          backgroundColor: item.meta.accentHex,
                        }}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]">
                {bundle.relation.status === "self"
                  ? t("publicProfile.thisIsYourPublicProfileVisitors")
                  : bundle.relation.status === "friends"
                    ? t("publicProfile.youAreFriendsSoYouCan")
                    : t("publicProfile.youOnlySeeProjectsInPublic")}
              </p>
              </div>
            </div>
          </section>

          <FeaturedRepos repos={portfolio?.featuredRepos ?? []} />

          <StudyHeatmap userId={displayProfile.id} isOwnProfile={bundle.relation.status === "self"} />

          <ProfileCertificates userId={displayProfile.id} />

          {/* Projetos visíveis do usuário em lista contínua */}
          <section
            aria-labelledby="public-profile-projects-title"
            className="space-y-3"
          >
            <h2
              id="public-profile-projects-title"
              className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {t("publicProfile.miniProjects")}{" "}
              <span className="font-mono text-xs font-normal text-[var(--text-muted)]">
                ({bundle.projects.length})
              </span>
            </h2>

            {bundle.projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("publicProfile.noProjectsYouCanSeeYet")}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {t("publicProfile.privateProjectsDoNotShowUp")} (<code className="font-mono text-xs">RN-204</code>).
                </p>
              </div>
            ) : (
              <div className="border-t border-[var(--border-subtle)]">
                {bundle.projects.map((item) => {
                  const meta = getLanguageMeta(item.project.primary_language);
                  return (
                    <article
                      key={item.project.id}
                      className="space-y-3 border-b border-[var(--border-subtle)] px-2 py-5 transition-colors hover:bg-[var(--bg-elevated)]/40 sm:px-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <LanguageBadge
                            language={item.project.primary_language}
                            size="xs"
                          />
                          <span className="font-mono text-xs text-[var(--text-muted)]">
                            {t(SANDBOX_VISIBILITY_LABEL_KEYS[item.project.visibility])}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-[var(--text-muted)]">
                          {t("publicProfile.updatedOn")}{" "}
                          {formatDatePtBr(item.project.updated_at)}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <h3 className="font-display text-base font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                          <button
                            type="button"
                            onClick={() => setSelectedProject(item)}
                            className="text-left transition-colors hover:text-[var(--accent-primary)]"
                          >
                            {item.project.title}
                          </button>
                        </h3>
                        {item.project.description ? (
                          <p className="line-clamp-2 max-w-[72ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                            {item.project.description}
                          </p>
                        ) : null}
                      </div>

                      <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] codit-code-surface bg-[var(--bg-code)]">
                        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 font-mono text-xs text-[var(--text-secondary)]">
                          <span className="truncate text-[var(--text-primary)]">
                            {meta.fileName}
                          </span>
                          <span className="shrink-0">
                            {item.project.source_code.length.toLocaleString(
                              readScreenLocale(),
                            )}{" "}
                            chars
                          </span>
                        </div>
                        <pre className="max-h-28 overflow-x-auto px-3 py-2.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
                          <code>
                            {item.project.source_code ||
                              t("community.noCode")}
                          </code>
                        </pre>
                      </div>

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
                          <span>{t("projectViewer.like")} ({item.likesCount})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedProject(item)}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        >
                          <span>{t("projectViewer.comment")} ({item.commentsCount})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedProject(item)}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        >
                          <span>{t("publicProfile.clone")}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {selectedProject ? (
        <ProjectViewerModal
          key={selectedProject.project.id}
          item={selectedProject}
          viewerId={viewerId}
          isOnline={isOnline}
          onClose={() => setSelectedProject(null)}
          onProjectMetaChange={handleProjectMetaChange}
        />
      ) : null}

      {viewerId && displayProfile && reportModalOpen ? (
        <ReportBlockModal
          isOpen={reportModalOpen}
          viewerId={viewerId}
          targetType="user"
          targetId={displayProfile.id}
          targetLabel={`${displayProfile.full_name} (@${displayProfile.username})`}
          blockUserId={displayProfile.id}
          isOnline={isOnline}
          onClose={() => setReportModalOpen(false)}
          onBlockedChange={() => {
            void reloadBundle();
          }}
        />
      ) : null}
    </main>
  );
}

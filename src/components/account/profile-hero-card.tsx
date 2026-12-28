"use client";

import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ProfileAvatar,
  ProfileIcon,
  ProfileSkillChips,
  ProfileSocialLinks,
} from "@/components/profile/profile-identity";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { BadgeList } from "@/components/social/badge-list";
import { OctopyProfileStatus } from "@/components/social/octopy-profile-status";
import type {
  ProfileRow,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";
import { getBadgeMeta } from "@/modules/learning/learning-schemas";
import { effectiveStreak } from "@/modules/learning/study-day";
import {
  clampBackgroundOpacity,
  computeProfileContentScrimOpacity,
  getProfileFontMeta,
} from "@/modules/profiles/profile-fonts";
import { resolveProfileMediaUrl } from "@/modules/profiles/profile-media-service";
import {
  getAccentThemeMeta,
  getBannerMeta,
} from "@/modules/profiles/profile-themes";
import { computeLanguageBreakdown } from "@/modules/sandbox/language-catalog";
import { getWallpaperPresetMeta } from "@/modules/theme/appearance-catalog";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";

interface ProfileHeroCardProps {
  profile: ProfileRow;
  userEmail: string;
  projects: readonly SandboxProjectRow[];
  isEditingPreview?: boolean;
  onEditBanner?: () => void;
  onEditStatus?: () => void;
  onOpenTitles?: () => void;
  statusDot?: ReactNode;
  titleBadge?: ReactNode;
  recentTitles?: ReactNode;
  completedTracks?: number | null;
  titlesCount?: number | null;
}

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

function countMemberDays(isoDate: string, now: number): number {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    return 1;
  }
  return Math.max(1, Math.floor((now - parsed) / 86_400_000) + 1);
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

const SECONDARY_ACTION =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 text-[13px] font-semibold whitespace-nowrap sm:px-4 sm:text-sm text-[var(--text-primary)] transition-[border-color,transform] hover:border-[var(--profile-accent)] active:scale-[0.97]";

const PANEL =
  "rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5";

export function ProfileHeroCard({
  profile,
  userEmail,
  projects,
  isEditingPreview = false,
  onEditBanner,
  onEditStatus,
  onOpenTitles,
  statusDot,
  titleBadge,
  recentTitles,
  completedTracks = null,
  titlesCount = null,
}: ProfileHeroCardProps) {
  const { t } = useI18n();
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const [failedBackgroundUrl, setFailedBackgroundUrl] = useState<string | null>(
    null,
  );
  const [now] = useState(() => Date.now());

  const banner = getBannerMeta(profile.banner_preset);
  const accentTheme = getAccentThemeMeta(profile.accent_theme);
  const profileFont = getProfileFontMeta(profile.profile_font);
  const breakdown = computeLanguageBreakdown(projects);

  const customBannerUrl = resolveProfileMediaUrl(profile.banner_path);
  const showCustomBanner =
    Boolean(customBannerUrl) && failedBannerUrl !== customBannerUrl;

  const customBackgroundUrl = resolveProfileMediaUrl(profile.background_path);
  const showCustomBackground =
    Boolean(customBackgroundUrl) && failedBackgroundUrl !== customBackgroundUrl;
  const backgroundPreset =
    !showCustomBackground &&
    profile.background_preset &&
    profile.background_preset !== "none"
      ? getWallpaperPresetMeta(profile.background_preset)
      : null;
  const hasActiveBackground = Boolean(showCustomBackground || backgroundPreset);
  const backgroundOpacity = clampBackgroundOpacity(
    profile.background_opacity,
    0.25,
  );
  const contentScrimOpacity = computeProfileContentScrimOpacity(
    backgroundOpacity,
    hasActiveBackground,
  );

  const statusExpired = profile.status_expires_at
    ? Date.parse(profile.status_expires_at) <= now
    : false;
  const badges = profile.badges ?? [];
  const displayName = profile.full_name || t("community.studentFallback");
  const publicHref = profile.username
    ? `/comunidade/perfil?u=${encodeURIComponent(profile.username)}`
    : null;
  const hasAchievements = Boolean(recentTitles) || badges.length > 0;

  const stats: ReadonlyArray<{ label: string; value: string | number }> = [
    { label: t("nav.projects"), value: projects.length },
    { label: t("gamePlus.badgeRule.kind.tracks_completed"), value: completedTracks ?? "—" },
    { label: t("profileHero.titles"), value: titlesCount ?? "—" },
    { label: t("profileHero.daysAsAMember"), value: countMemberDays(profile.created_at, now) },
    { label: t("learning.stats.xp"), value: profile.xp_total ?? 0 },
    { label: t("profileHero.dayStreak"), value: effectiveStreak(profile.current_streak, profile.last_activity_date) },
  ];

  const cardStyle = {
    ...accentTheme.cssVars,
    "--profile-font-family": profileFont.fontFamily,
  } as CSSProperties;

  const avatar = (
    <ProfileAvatar
      name={displayName}
      username={profile.username || userEmail}
      avatarUrl={profile.avatar_url}
      avatarPath={profile.avatar_path}
      frame={profile.avatar_frame}
      dot={statusDot}
    />
  );

  return (
    <section
      aria-labelledby="profile-section-title"
      style={cardStyle}
      className="codit-profile-font-scope min-w-0 space-y-3"
    >
      <div>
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
              className={`absolute inset-0 opacity-80 ${banner.patternClass}`}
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

          {isEditingPreview ? (
            <span className="absolute left-3 top-3 inline-flex min-h-8 items-center gap-1.5 rounded-full bg-black/60 px-3 text-[11px] font-semibold text-white">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[var(--status-success)]"
              />
              {t("profileHero.preview")}
            </span>
          ) : null}

          {onEditBanner ? (
            <button
              type="button"
              onClick={onEditBanner}
              className="absolute right-3 top-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/25 bg-black/55 px-3 text-xs font-semibold text-white backdrop-blur-sm transition-[background-color,transform] hover:bg-black/75 active:scale-[0.97]"
            >
              <ProfileIcon name="camera" />
              {t("profileHero.editBanner")}
            </button>
          ) : null}
        </div>

        <div className="codit-rise relative z-10 mx-2 -mt-14 rounded-2xl border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-surface)_76%,transparent)] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.6)] backdrop-blur-xl sm:mx-4">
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

          <div className="relative space-y-5 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="flex items-start justify-between gap-3">
              <div className="-mt-10">
                {onEditStatus ? (
                  <button
                    type="button"
                    onClick={onEditStatus}
                    className="block rounded-full transition-transform active:scale-[0.97]"
                  >
                    <span className="sr-only">{t("profileHero.changeStatusFromThePhoto")}</span>
                    <span aria-hidden="true" className="block">{avatar}</span>
                  </button>
                ) : (
                  avatar
                )}
              </div>
              {onEditStatus ? (
                <button
                  type="button"
                  onClick={onEditStatus}
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-[border-color,transform] hover:border-[var(--profile-accent)] active:scale-[0.97]"
                >
                  <ProfileIcon name="smile" />
                  {t("profileHero.setStatus")}
                </button>
              ) : null}
            </div>

            <div className="space-y-2.5">
              <div>
                <h2
                  id="profile-section-title"
                  className="text-balance break-words text-2xl font-bold leading-tight tracking-tight text-[var(--text-primary)] sm:text-3xl"
                >
                  {displayName}
                </h2>
                {publicHref ? (
                  <Link
                    href={publicHref}
                    className="break-all font-mono text-sm text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
                  >
                    @{profile.username}
                  </Link>
                ) : null}
              </div>
              <BadgeList badges={profile.discord_badges} size="sm" />
              {titleBadge ? <div>{titleBadge}</div> : null}
              {profile.headline ? (
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {profile.headline}
                </p>
              ) : titleBadge ? null : (
                <p className="text-pretty text-sm text-[var(--text-secondary)]">
                  {t("profileHero.addYourTitleOrGoalUnder")}
                </p>
              )}
              <div>
                <OctopyProfileStatus
                  mood={profile.octopy_companion}
                  text={statusExpired ? null : profile.octopy_status_text}
                  emoji={statusExpired ? null : profile.octopy_status_emoji}
                  gifUrl={profile.octopy_status_gif_url}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Link
                href="/projetos"
                className={`col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-[background-color,transform] active:scale-[0.97] ${accentTheme.buttonClass}`}
              >
                <ProfileIcon name="folder" />
                {t("profileHero.myProjects")} ({projects.length})
              </Link>
              <Link
                href="/trilhas"
                className={`${SECONDARY_ACTION} ${publicHref ? "" : "col-span-2"}`}
              >
                <ProfileIcon name="book" />
                {t("nav.tracks")}
              </Link>
              {publicHref ? (
                <Link
                  href={publicHref}
                  aria-label={t("profileHero.seePublicProfile")}
                  className={SECONDARY_ACTION}
                >
                  <ProfileIcon name="eye" />
                  {t("profileHero.publicProfile")}
                </Link>
              ) : null}
            </div>

            <div className="space-y-3">
              {profile.bio ? (
                <p className="max-w-prose text-pretty text-sm leading-relaxed text-[var(--text-secondary)]">
                  {profile.bio}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                {profile.location ? (
                  <span className="inline-flex items-center gap-1.5">
                    <ProfileIcon name="pin" size={14} />
                    {profile.location}
                  </span>
                ) : null}
                <span>{t("profileHero.memberSince")} {formatMemberSince(profile.created_at)}</span>
                <span className="break-all">
                  {profile.show_email ? userEmail : t("profileHero.emailHiddenOnTheCard")}
                </span>
              </div>
            </div>

            <ProfileSocialLinks
              githubUsername={profile.github_username}
              linkedinUrl={toSafeExternalUrl(profile.linkedin_url)}
              websiteUrl={toSafeExternalUrl(profile.website_url)}
            />
            <ProfileSkillChips skills={profile.skills} />
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex flex-col-reverse justify-end gap-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5"
          >
            <dt className="text-[11px] leading-tight text-[var(--text-muted)]">
              {stat.label}
            </dt>
            <dd className="font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className={`space-y-3 ${PANEL}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {t("profileHero.recentAchievements")}
          </h3>
          {onOpenTitles ? (
            <button
              type="button"
              onClick={onOpenTitles}
              className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-semibold text-[color-mix(in_srgb,var(--profile-accent-text)_60%,var(--text-primary))] underline-offset-4 hover:underline"
            >
              {t("profileHero.myTitles")}
            </button>
          ) : null}
        </div>
        {hasAchievements ? (
          <div className="flex flex-wrap items-center gap-2">
            {recentTitles}
            {badges.map((badgeId) => {
              const meta = getBadgeMeta(badgeId);
              return (
                <span
                  key={badgeId}
                  title={meta.description}
                  className={`inline-flex min-h-7 items-center rounded-full border px-3 text-xs font-semibold ${meta.toneClass}`}
                >
                  {meta.label}
                </span>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            {t("profileHero.finishYourFirstLessonToEarn")}
          </p>
        )}
      </div>

      {breakdown.length > 0 ? (
        <div className={`space-y-2.5 ${PANEL}`}>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            {t("profileHero.languagesInYourProjects")}
          </h3>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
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
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            {breakdown.map((item) => (
              <li
                key={item.language}
                className="inline-flex items-center gap-1.5 text-[var(--text-muted)]"
              >
                <LanguageIcon language={item.language} size={14} />
                <span className="font-medium text-[var(--text-primary)]">
                  {item.meta.label}
                </span>
                <span>
                  {item.percent}% ({item.count})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

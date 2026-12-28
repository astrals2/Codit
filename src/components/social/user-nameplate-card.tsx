"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { BadgeList } from "@/components/social/badge-list";
import { UserAvatar } from "@/components/social/user-avatar";
import type {
  ProfileNameplatePreset,
  ProfileNameplateType,
  PublicDiscordBadge,
} from "@/lib/supabase/database.types";
import { resolveProfileMediaUrl } from "@/modules/profiles/profile-media-service";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import {
  getNameplatePresetMeta,
  isAllowedNameplatePreset,
  isAllowedNameplateType,
} from "@/modules/profiles/profile-themes";
import { useI18n } from "@/modules/i18n/i18n-provider";

export interface UserNameplateCardProps {
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarPath?: string | null;
  avatarSize?: "sm" | "md";
  avatarSlot?: ReactNode;
  badges?: readonly PublicDiscordBadge[] | null;
  maxBadges?: number;
  nameplateType?: ProfileNameplateType | null;
  nameplatePreset?: ProfileNameplatePreset | null;
  nameplatePath?: string | null;
  nameplateImageUrl?: string | null;
  statusDot?: "online" | "call" | "none";
  userId?: string | null;
  statusLabel?: string | null;
  titleSuffix?: ReactNode;
  subtitle?: ReactNode;
  metaRight?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  compact?: boolean;
  highlightTitle?: boolean;
  href?: string;
  onClick?: () => void;
  className?: string;
}

export function resolveNameplateVisual(input: {
  nameplateType?: ProfileNameplateType | null;
  nameplatePreset?: ProfileNameplatePreset | null;
  nameplatePath?: string | null;
  nameplateImageUrl?: string | null;
}): {
  mode: "none" | "preset" | "image";
  imageUrl: string | null;
  preset: ReturnType<typeof getNameplatePresetMeta>;
} {
  const safeType = isAllowedNameplateType(input.nameplateType)
    ? input.nameplateType
    : "none";
  const safePreset = isAllowedNameplatePreset(input.nameplatePreset)
    ? input.nameplatePreset
    : "none";
  const presetMeta = getNameplatePresetMeta(safePreset);

  if (safeType === "image") {
    const resolvedFromPath = resolveProfileMediaUrl(input.nameplatePath);
    const trimmedUrl = input.nameplateImageUrl?.trim() || null;
    const imageUrl = resolvedFromPath ?? trimmedUrl;
    if (imageUrl) {
      return { mode: "image", imageUrl, preset: presetMeta };
    }
    if (safePreset !== "none") {
      return { mode: "preset", imageUrl: null, preset: presetMeta };
    }
    return { mode: "none", imageUrl: null, preset: presetMeta };
  }

  if (safeType === "preset" && safePreset !== "none") {
    return { mode: "preset", imageUrl: null, preset: presetMeta };
  }

  return { mode: "none", imageUrl: null, preset: presetMeta };
}

export function UserNameplateCard({
  name,
  username,
  avatarUrl,
  avatarPath,
  avatarSize = "md",
  avatarSlot,
  badges,
  maxBadges = 4,
  nameplateType,
  nameplatePreset,
  nameplatePath,
  nameplateImageUrl,
  statusDot = "none",
  userId,
  statusLabel,
  titleSuffix,
  subtitle,
  metaRight,
  trailing,
  selected = false,
  compact = false,
  highlightTitle = false,
  href,
  onClick,
  className = "",
}: UserNameplateCardProps) {
  const { t } = useI18n();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const nameplatesEnabled = useFeatureFlag("nameplates");

  const visual = resolveNameplateVisual({
    // PROD-01: sem a flag, a linha aparece sem faixa decorativa.
    nameplateType: nameplatesEnabled ? nameplateType : "none",
    nameplatePreset,
    nameplatePath,
    nameplateImageUrl,
  });

  const showImage =
    visual.mode === "image" &&
    Boolean(visual.imageUrl) &&
    failedImageUrl !== visual.imageUrl;
  const showPreset =
    visual.mode === "preset" ||
    (visual.mode === "image" && !showImage && visual.preset.id !== "none");
  const hasStyledBackground = showImage || showPreset;

  const paddingClass = compact ? "px-2.5 py-2" : "px-3 py-2.5";

  const surfaceClass = selected
    ? hasStyledBackground
      ? "border-[var(--accent-primary)]/70 ring-1 ring-[var(--accent-primary)]/40"
      : "border-[var(--accent-primary)]/45 bg-accent-soft/65"
    : hasStyledBackground
      ? "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
      : "border-transparent hover:bg-[var(--bg-elevated)]/60";

  const content = (
    <>
      {hasStyledBackground ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          {showImage && visual.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={visual.imageUrl}
              alt=""
              onError={() => setFailedImageUrl(visual.imageUrl)}
              className="h-full w-full object-cover object-center"
            />
          ) : showPreset ? (
            <>
              <div
                className={`h-full w-full ${visual.preset.gradientClass}`}
              />
              {visual.preset.patternClass ? (
                <div
                  className={`absolute inset-0 opacity-45 ${visual.preset.patternClass}`}
                />
              ) : null}
            </>
          ) : null}

          {/* Gradiente lateral de leitura: garante contraste à esquerda e exibe o nameplate à direita */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, color-mix(in srgb, var(--bg-surface) 92%, rgba(9, 10, 15, 0.45)) 0%, color-mix(in srgb, var(--bg-surface) 78%, rgba(9, 10, 15, 0.3)) 46%, color-mix(in srgb, var(--bg-surface) 28%, rgba(9, 10, 15, 0.14)) 80%, transparent 100%)",
            }}
          />
        </div>
      ) : null}

      <div className="relative z-10 flex min-w-0 flex-1 items-center gap-3">
        <div className="relative shrink-0">
          {avatarSlot ?? (
            <UserAvatar
              userId={statusDot === "none" ? userId : undefined}
              name={name}
              username={username}
              avatarUrl={avatarUrl}
              avatarPath={avatarPath}
              size={avatarSize}
              className="rounded-full"
            />
          )}
          {statusDot === "call" ? (
            <span
              aria-label={t("nav.activeCall")}
              className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 animate-pulse rounded-full border-2 border-[var(--bg-surface)] bg-[var(--status-success)]"
            />
          ) : statusDot === "online" ? (
            <span
              aria-label={t("common.online")}
              className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--status-success)]"
            />
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
              <span
                className={`truncate text-sm ${
                  highlightTitle
                    ? "font-extrabold text-[var(--text-primary)]"
                    : "font-semibold text-[var(--text-primary)]"
                }`}
              >
                {name}
              </span>
              {badges && badges.length > 0 ? (
                <span className="shrink-0">
                  <BadgeList
                    badges={badges}
                    size="xs"
                    maxVisible={maxBadges}
                  />
                </span>
              ) : null}
              {username && !subtitle ? (
                <span className="truncate font-mono text-xs text-[var(--text-muted)]">
                  @{username}
                </span>
              ) : null}
              {titleSuffix}
            </div>
            {metaRight ? (
              <div
                className={`shrink-0 ${
                  hasStyledBackground
                    ? "rounded-md bg-[var(--bg-surface)]/75 px-1.5 py-0.5 backdrop-blur-xs"
                    : ""
                }`}
              >
                {metaRight}
              </div>
            ) : null}
          </div>

          {subtitle || statusLabel ? (
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]">
                {subtitle}
              </div>
              {statusLabel ? (
                <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] backdrop-blur-xs">
                  {statusLabel}
                </span>
              ) : null}
              {trailing}
            </div>
          ) : trailing ? (
            <div className="mt-0.5 flex items-center justify-end">{trailing}</div>
          ) : null}
        </div>
      </div>
    </>
  );

  const baseClass = `relative flex w-full items-center overflow-hidden rounded-xl border text-left transition-all ${paddingClass} ${surfaceClass} ${className}`;

  if (href) {
    return (
      <Link href={href} className={baseClass}>
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}

"use client";

import { PresenceDot } from "@/components/profile/presence-indicators";
import Image from "next/image";
import { useState } from "react";
import {
  getInitials,
  isSafeHttpUrl,
} from "@/components/social/social-labels";
import { reportClientError } from "@/lib/telemetry/error-reporter";
import { resolveProfileMediaUrl } from "@/modules/profiles/profile-media-service";
import { isAllowedAvatarPath } from "@/modules/profiles/profile-themes";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function extractSafeAvatarOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
    return `${parsed.protocol}//[non-http]`;
  } catch {
    return rawUrl.startsWith("/") ? "relative-asset" : "invalid-url";
  }
}

export function reportAvatarLoadFailure(avatarUrl: string): void {
  const origin = extractSafeAvatarOrigin(avatarUrl);
  void reportClientError(
    new Error(`Falha ao carregar imagem de avatar (${origin}).`),
    {
      source: "manual",
      metadata: {
        kind: "avatar_load_failed",
        origin,
      },
    },
  );
}

export interface AvatarSource {
  src: string | null;
  isPixel: boolean;
  /** true quando a URL pode ser exibida (http(s), avatar pixel do catálogo ou blob local). */
  isRenderable: boolean;
}

/** Resolve a imagem de avatar (Storage tem prioridade sobre a URL externa). */
export function resolveAvatarSource(
  avatarUrl?: string | null,
  avatarPath?: string | null,
): AvatarSource {
  const resolvedStorageUrl = avatarPath
    ? resolveProfileMediaUrl(avatarPath)
    : null;
  const src = resolvedStorageUrl ?? avatarUrl ?? null;
  const isPixel =
    !resolvedStorageUrl && Boolean(src) && isAllowedAvatarPath(src ?? "");
  const isBlobPreview = Boolean(src?.startsWith("blob:"));
  return {
    src,
    isPixel,
    isRenderable: Boolean(src) && (isSafeHttpUrl(src) || isPixel || isBlobPreview),
  };
}

export type AvatarSize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<AvatarSize, { box: string; px: number; text: string }> = {
  sm: { box: "h-9 w-9 rounded-xl", px: 36, text: "text-xs" },
  md: { box: "h-12 w-12 rounded-2xl", px: 48, text: "text-sm" },
  lg: { box: "h-16 w-16 rounded-2xl", px: 64, text: "text-lg" },
  xl: { box: "h-20 w-20 rounded-2xl sm:h-24 sm:w-24", px: 96, text: "text-xl sm:text-2xl" },
};

export interface UserAvatarProps {
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  avatarPath?: string | null;
  size?: AvatarSize;
  className?: string;
  /** Quando informado, mostra o indicador de presença no canto do avatar. */
  userId?: string | null;
}

export function UserAvatar({
  name,
  username,
  avatarUrl,
  avatarPath,
  size = "md",
  className = "",
  userId,
}: UserAvatarProps) {
  const { t } = useI18n();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const spec = SIZE_CLASSES[size];

  const source = resolveAvatarSource(avatarUrl, avatarPath);
  const effectiveSrc = source.src;
  const isPixelAvatar = source.isPixel;
  const hasValidImage = source.isRenderable && failedUrl !== effectiveSrc;

  const picture = (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden border border-[var(--border-subtle)] bg-accent-soft font-bold text-[var(--avatar-fg,var(--accent-primary-hover))] ${spec.box} ${spec.text} ${className}`.trim()}
    >
      {hasValidImage && effectiveSrc ? (
        <Image
          src={effectiveSrc}
          alt={t("userAvatar.nameSAvatar", { name })}
          width={spec.px}
          height={spec.px}
          unoptimized
          // Avatares do Google (lh3.googleusercontent.com) recusam com frequência pedidos com Referer.
          referrerPolicy="no-referrer"
          onError={() => {
            setFailedUrl(effectiveSrc);
            reportAvatarLoadFailure(effectiveSrc);
          }}
          className={`h-full w-full ${
            isPixelAvatar
              ? "bg-[var(--bg-elevated)] object-contain p-0.5"
              : "object-cover"
          }`}
          style={isPixelAvatar ? { imageRendering: "pixelated" } : undefined}
        />
      ) : (
        <span aria-hidden="true">{getInitials(name, username)}</span>
      )}
    </span>
  );

  if (!userId) {
    return picture;
  }

  return (
    <span className="relative inline-flex shrink-0">
      {picture}
      <span className="absolute -bottom-0.5 -right-0.5">
        <PresenceDot userId={userId} size={size === "sm" ? 10 : 12} />
      </span>
    </span>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import type {
  BadgeIconKey,
  PublicDiscordBadge,
} from "@/lib/supabase/database.types";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function BadgeGlyph({
  iconKey,
  size = 13,
}: {
  iconKey: BadgeIconKey;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.1,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (iconKey) {
    case "crown":
      return (
        <svg {...common}>
          <path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z" />
          <path d="M5 20h14" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "verified":
      return (
        <svg {...common}>
          <path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "code":
      return (
        <svg {...common}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    case "bug_hunter":
      return (
        <svg {...common}>
          <path d="m8 2 1.88 1.88" />
          <path d="M14.12 3.88 16 2" />
          <path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
          <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
          <path d="M12 20v-9" />
          <path d="M6.53 9C4.6 8.8 3 7.1 3 5" />
          <path d="M6 13H2" />
          <path d="M3 21c0-2.1 1.7-3.9 3.8-4" />
          <path d="M20.97 5c0 2.1-1.6 3.8-3.5 4" />
          <path d="M22 13h-4" />
          <path d="M17.2 17c2.1.1 3.8 1.9 3.8 4" />
        </svg>
      );
    case "terminal":
      return (
        <svg {...common}>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" x2="20" y1="19" y2="19" />
        </svg>
      );
    case "rocket":
      return (
        <svg {...common}>
          <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
          <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
          <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
          <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
        </svg>
      );
    case "trophy":
      return (
        <svg {...common}>
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
          <path d="M4 22h16" />
          <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
          <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
          <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
        </svg>
      );
    case "heart":
      return (
        <svg {...common}>
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    case "sparkles":
    default:
      return (
        <svg {...common}>
          <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
        </svg>
      );
  }
}

export interface BadgeListProps {
  badges: readonly PublicDiscordBadge[] | null | undefined;
  size?: "xs" | "sm" | "md";
  maxVisible?: number;
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<BadgeListProps["size"]>,
  { button: string; icon: number; img: string }
> = {
  xs: { button: "h-5 w-5 rounded-[5px]", icon: 11, img: "h-3.5 w-3.5" },
  sm: { button: "h-6 w-6 rounded-md", icon: 13, img: "h-4 w-4" },
  md: { button: "h-7 w-7 rounded-md", icon: 15, img: "h-4.5 w-4.5" },
};

export function BadgeList({
  badges,
  size = "sm",
  maxVisible,
  className = "",
}: BadgeListProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const tooltipBaseId = useId();
  const [openBadgeId, setOpenBadgeId] = useState<string | null>(null);
  const [hoveredBadgeId, setHoveredBadgeId] = useState<string | null>(null);
  const [failedIconUrls, setFailedIconUrls] = useState<Record<string, boolean>>(
    {},
  );

  useEffect(() => {
    if (!openBadgeId) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpenBadgeId(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenBadgeId(null);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openBadgeId]);

  if (!badges || badges.length === 0) {
    return null;
  }

  const limit =
    typeof maxVisible === "number" && maxVisible > 0
      ? Math.min(maxVisible, badges.length)
      : badges.length;
  const visibleBadges = badges.slice(0, limit);
  const overflowCount = badges.length - visibleBadges.length;
  const metrics = SIZE_CLASSES[size];

  return (
    <div
      ref={containerRef}
      role="list"
      aria-label={t("badgeList.profileBadges")}
      className={`inline-flex flex-wrap items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/85 px-1 py-0.5 ${className}`}
    >
      {visibleBadges.map((badge) => {
        const isTooltipVisible =
          openBadgeId === badge.id || hoveredBadgeId === badge.id;
        const tooltipId = `${tooltipBaseId}-${badge.id}`;
        const showCustomImage =
          Boolean(badge.icon_url) && !failedIconUrls[badge.icon_url ?? ""];

        return (
          <div
            key={badge.id}
            role="listitem"
            className="relative inline-flex items-center"
            onMouseEnter={() => setHoveredBadgeId(badge.id)}
            onMouseLeave={() =>
              setHoveredBadgeId((current) =>
                current === badge.id ? null : current,
              )
            }
          >
            <button
              type="button"
              aria-label={`${badge.name}: ${badge.description}`}
              aria-describedby={isTooltipVisible ? tooltipId : undefined}
              aria-expanded={openBadgeId === badge.id}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setOpenBadgeId((current) =>
                  current === badge.id ? null : badge.id,
                );
              }}
              onFocus={() => setHoveredBadgeId(badge.id)}
              onBlur={() =>
                setHoveredBadgeId((current) =>
                  current === badge.id ? null : current,
                )
              }
              style={{
                color: badge.color,
                backgroundColor: `color-mix(in srgb, ${badge.color} 16%, transparent)`,
                borderColor: `color-mix(in srgb, ${badge.color} 38%, transparent)`,
              }}
              className={`inline-flex items-center justify-center border transition-transform hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] ${metrics.button}`}
            >
              {showCustomImage && badge.icon_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={badge.icon_url}
                  alt=""
                  onError={() =>
                    setFailedIconUrls((prev) => ({
                      ...prev,
                      [badge.icon_url ?? ""]: true,
                    }))
                  }
                  className={`${metrics.img} rounded-[3px] object-contain`}
                />
              ) : (
                <BadgeGlyph iconKey={badge.icon_key} size={metrics.icon} />
              )}
            </button>

            {isTooltipVisible ? (
              <div
                id={tooltipId}
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-max max-w-[220px] -translate-x-1/2 rounded-md border border-[var(--border-strong,var(--border-subtle))] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left shadow-lg"
              >
                <div className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: badge.color }}
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {badge.name}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                  {badge.description}
                </p>
              </div>
            ) : null}
          </div>
        );
      })}

      {overflowCount > 0 ? (
        <span
          title={t("badgeList.countMoreBadges", { count: overflowCount })}
          className="px-1 font-mono text-[11px] font-semibold text-[var(--text-muted)]"
        >
          +{overflowCount}
        </span>
      ) : null}
    </div>
  );
}

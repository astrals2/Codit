"use client";

import { ButtonLink } from "@/components/ui/button";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { TrackWithLessonsAndProgress } from "@/modules/learning/learning-service";
import { buildPlacementPath } from "@/modules/learning/track-exam-service";
import { learningAuthHref } from "@/modules/learning/track-unlock";

export function LockIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Aviso de trilha bloqueada: o que falta e as trilhas que a liberam. */
export function TrackLockNotice({
  lockHint,
  unlockingTracks,
  selectTrack,
  isSignedIn,
  placementTrack = null,
}: {
  lockHint: string;
  unlockingTracks: readonly TrackWithLessonsAndProgress[];
  selectTrack: (trackId: string) => void;
  isSignedIn: boolean;
  placementTrack?: { slug: string; title: string } | null;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby="codit-path-lock-title"
      className="mt-4 space-y-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-4"
    >
      <div className="flex items-start gap-3">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-secondary)]">
          <LockIcon />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 id="codit-path-lock-title" className="text-sm font-semibold text-[var(--text-primary)]">
            {t("learning.lock.title")}
          </h3>
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{lockHint}</p>
        </div>
      </div>
      {unlockingTracks.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("learning.lock.unlockedBy")}>
          {unlockingTracks.map((item) => (
            <li key={item.track.id}>
              <button
                type="button"
                onClick={() => selectTrack(item.track.id)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
              >
                {item.track.title}
                <span className="codit-num font-medium text-[var(--text-secondary)]">
                  {t("learning.path.lessonsCount", { done: item.completedCount, total: item.totalCount })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {isSignedIn && placementTrack ? (
        <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("placement.offer", { track: placementTrack.title })}
          </p>
          <ButtonLink href={buildPlacementPath(placementTrack.slug)} variant="secondary">
            {t("placement.start")}
          </ButtonLink>
        </div>
      ) : null}
      {!isSignedIn ? (
        <ButtonLink href={learningAuthHref("/trilhas")}>{t("learning.guest.signup")}</ButtonLink>
      ) : null}
    </section>
  );
}

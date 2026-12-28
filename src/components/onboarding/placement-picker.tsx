"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getLessonLanguageMeta } from "@/modules/learning/lesson-language-meta";
import { fetchPlacementTracks, type PlacementTrack } from "@/modules/learning/placement-tracks";
import { buildPlacementPath } from "@/modules/learning/track-exam-service";

/** Quem já programa: prova curta por linguagem para abrir níveis, ou vai direto aos projetos. */
export function PlacementPicker({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useI18n();
  const [tracks, setTracks] = useState<PlacementTrack[] | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    let cancelled = false;
    void fetchPlacementTracks().then((items) => {
      if (!cancelled) setTracks(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section
      aria-labelledby="placement-picker-title"
      className="space-y-4 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2
            id="placement-picker-title"
            ref={headingRef}
            tabIndex={-1}
            className="text-base font-semibold text-[var(--text-primary)] outline-none"
          >
            {t("placement.pickTitle")}
          </h2>
          <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {tracks?.length === 0 ? t("placement.pickEmpty") : t("placement.pickDetail")}
          </p>
        </div>
        <Button variant="ghost" className="min-h-11 shrink-0" onClick={onDismiss}>
          {t("onboarding.goal.skip")}
        </Button>
      </div>
      {tracks === null ? (
        <div role="status" aria-label={t("exam.loading")} className="flex flex-wrap gap-2">
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 w-28" />
          <Skeleton className="h-11 w-28" />
        </div>
      ) : tracks.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("placement.pickLabel")}>
          {tracks.map((track) => (
            <li key={track.id}>
              <Link
                href={buildPlacementPath(track.slug)}
                className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
              >
                <LanguageIcon language={track.language} size={18} />
                {getLessonLanguageMeta(track.language).label}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <ButtonLink href="/projetos" variant="secondary">
        {t("placement.goToProjects")}
      </ButtonLink>
    </section>
  );
}

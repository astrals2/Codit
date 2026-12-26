"use client";

import { useEffect, useMemo, useState } from "react";
import { useMinuteClock } from "@/components/today/use-minute-clock";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  computeSeasonProgress,
  fetchCompletedSeasonSlugs,
  type SeasonConfig,
  type SeasonProgress,
} from "@/modules/learning/advent";

/** Progresso da temporada; `ready` é falso no HTML estático (sem data local). */
export function useSeasonProgress(
  season: SeasonConfig,
  userId: string | null,
): { progress: SeasonProgress; ready: boolean; now: Date | null } {
  const now = useMinuteClock();
  const [done, setDone] = useState<{ userId: string; slugs: Set<string> } | null>(null);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!userId || !client) {
      return undefined;
    }
    let cancelled = false;
    fetchCompletedSeasonSlugs(userId, client, season)
      .then((slugs) => {
        if (!cancelled) {
          setDone({ userId, slugs });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDone({ userId, slugs: new Set() });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [season, userId]);

  const slugs = done && done.userId === userId ? done.slugs : null;
  const progress = useMemo(
    () => computeSeasonProgress(season, slugs ?? [], now),
    [now, season, slugs],
  );
  return { progress, ready: now !== null, now };
}

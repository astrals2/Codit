"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  getConceptMastery,
  pickAdaptiveFocus,
  type ConceptMastery,
  type MasteryLevel,
} from "@/modules/learning/concept-mastery";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const LEVEL_META: Record<MasteryLevel, { label: TranslationKey; bar: string; text: string }> = {
  new: {
    label: "conceptMastery.new",
    bar: "bg-[var(--border-strong)]",
    text: "text-[var(--text-muted)]",
  },
  learning: {
    label: "conceptMastery.learning",
    bar: "bg-[var(--status-warning)]",
    text: "text-[var(--status-warning)]",
  },
  practicing: {
    label: "conceptMastery.practicing",
    bar: "bg-[var(--accent-primary)]",
    text: "text-[var(--accent-primary)]",
  },
  mastered: {
    label: "conceptMastery.mastered",
    bar: "bg-[var(--status-success)]",
    text: "text-[var(--status-success)]",
  },
};

function focusReason(focus: ConceptMastery): string {
  if (focus.reviewsDue > 0) {
    return translateForScreen(focus.reviewsDue === 1 ? "conceptMastery.dueOne" : "conceptMastery.dueMany", {
      count: focus.reviewsDue,
      concept: focus.label.toLowerCase(),
    });
  }
  if (focus.level === "new") {
    return translateForScreen("conceptMastery.youHaveNotPracticedConceptYet", { concept: focus.label.toLowerCase() });
  }
  const accuracy =
    focus.accuracy === null ? "" : translateForScreen("conceptMastery.yourSubmissionsArePercentCorrect", { percent: Math.round(focus.accuracy * 100) });
  return translateForScreen("conceptMastery.conceptIsTheConceptWhereYou", { concept: focus.label, accuracy });
}

/** Mapa de domínio por conceito com a próxima lição sugerida. */
export function ConceptMasteryPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t } = useI18n();
  const [items, setItems] = useState<ConceptMastery[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    getConceptMastery(client)
      .then((rows) => {
        if (!cancelled) setItems(rows.filter((row) => row.lessonsTotal > 0));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (failed || !items || items.length === 0) return null;

  const focus = pickAdaptiveFocus(items);
  const masteredCount = items.filter((item) => item.level === "mastered").length;

  return (
    <section
      aria-labelledby="codit-concept-map-title"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 space-y-0.5">
          <h2
            id="codit-concept-map-title"
            className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
          >
            {t("conceptMastery.conceptMap")}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {t("conceptMastery.workedOutFromFinishedLessonsHow")}
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
          {masteredCount}/{items.length} dominados
        </span>
      </div>

      {focus && focus.nextLessonSlug ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--border-subtle)] bg-[var(--accent-soft)] px-4 py-3 sm:px-5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {t("conceptMastery.nextStep")} {focus.nextLessonTitle ?? focus.label}
            </p>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {focusReason(focus)}
            </p>
          </div>
          <Link
            href={`/trilhas/licao?slug=${encodeURIComponent(focus.nextLessonSlug)}`}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] transition-colors hover:bg-[var(--accent-primary-hover)]"
          >
            {t("conceptMastery.practiceNow")}
          </Link>
        </div>
      ) : null}

      <ul className="grid grid-cols-1 gap-px bg-[var(--border-subtle)] sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => {
          const meta = LEVEL_META[item.level];
          return (
            <li key={item.concept} className="space-y-2 bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                  {item.label}
                </span>
                <span className={`shrink-0 font-mono text-[11px] font-medium ${meta.text}`}>
                  {t(meta.label)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t("conceptMastery.masteryOfConcept", { concept: item.label })}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={item.score}
                className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
              >
                <div
                  className={`h-full rounded-full ${meta.bar}`}
                  style={{ width: `${Math.max(item.score, item.level === "new" ? 0 : 4)}%` }}
                />
              </div>
              <p className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                {item.lessonsCompleted}/{item.lessonsTotal} {t("wrapped.slide.lessons.label")}
                {item.accuracy !== null ? ` · ${Math.round(item.accuracy * 100)}% acerto` : ""}
                {item.reviewsDue > 0 ? ` · ${item.reviewsDue} a revisar` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

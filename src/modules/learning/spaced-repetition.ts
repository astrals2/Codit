import { translateForScreen } from "@/modules/i18n/i18n-service";

export interface SpacedRepetitionState {
  intervalDays: number;
  easeFactor: number;
  repetitions: number;
  lapses: number;
  reviewsTotal: number;
  reviewsPassed: number;
}

export interface SpacedRepetitionAttempt {
  passed: boolean;
  hintLevelUsed: number;
  reviewedAt: Date;
}

export interface SpacedRepetitionSchedule extends SpacedRepetitionState {
  quality: number;
  nextReviewAt: Date;
  lastReviewedAt: Date;
}

export const DEFAULT_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;
export const MAX_EASE_FACTOR = 2.8;
export const MAX_INTERVAL_DAYS = 365;
export const FAILURE_RETRY_HOURS = 12;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampHintLevel(level: number): number {
  if (!Number.isFinite(level)) {
    return 0;
  }
  return Math.min(3, Math.max(0, Math.round(level)));
}

/**
 * Calcula o próximo agendamento de revisão espaçada (SM-2 adaptado).
 * Espelha exatamente a lógica de public._upsert_lesson_review_internal no PostgreSQL:
 * - Erro (`passed = false`): reinicia repetições, incrementa lapses, reduz facilidade e agenda em +12h.
 * - Acerto com dica nível 3: conta como acerto fraco (qualidade 3), intervalo curto e leve queda de facilidade.
 * - Acerto com dica nível 1 ou 2: qualidade 4, mantém facilidade e avança intervalo moderado.
 * - Acerto sem dica: qualidade 5, eleva facilidade até 2.80 e agenda mais adiante.
 */
export function computeNextLessonReview(
  current: Partial<SpacedRepetitionState> | null | undefined,
  attempt: SpacedRepetitionAttempt,
): SpacedRepetitionSchedule {
  const now = new Date(attempt.reviewedAt.getTime());
  const hint = clampHintLevel(attempt.hintLevelUsed);

  let easeFactor =
    typeof current?.easeFactor === "number" && Number.isFinite(current.easeFactor)
      ? current.easeFactor
      : DEFAULT_EASE_FACTOR;
  let intervalDays =
    typeof current?.intervalDays === "number" && Number.isFinite(current.intervalDays)
      ? Math.max(0, Math.round(current.intervalDays))
      : 0;
  let repetitions =
    typeof current?.repetitions === "number" && Number.isFinite(current.repetitions)
      ? Math.max(0, Math.round(current.repetitions))
      : 0;
  let lapses =
    typeof current?.lapses === "number" && Number.isFinite(current.lapses)
      ? Math.max(0, Math.round(current.lapses))
      : 0;
  const reviewsTotal =
    (typeof current?.reviewsTotal === "number" && Number.isFinite(current.reviewsTotal)
      ? Math.max(0, Math.round(current.reviewsTotal))
      : 0) + 1;
  const reviewsPassed =
    (typeof current?.reviewsPassed === "number" && Number.isFinite(current.reviewsPassed)
      ? Math.max(0, Math.round(current.reviewsPassed))
      : 0) + (attempt.passed ? 1 : 0);

  let quality: number;
  let nextReviewAt: Date;

  if (!attempt.passed) {
    quality = 1;
    repetitions = 0;
    lapses += 1;
    intervalDays = 1;
    easeFactor = Math.max(MIN_EASE_FACTOR, round2(easeFactor - 0.2));
    nextReviewAt = new Date(now.getTime() + FAILURE_RETRY_HOURS * HOUR_MS);
  } else if (hint >= 3) {
    quality = 3;
    if (repetitions === 0) {
      repetitions = 1;
      intervalDays = 1;
    } else {
      intervalDays = Math.min(
        MAX_INTERVAL_DAYS,
        Math.max(1, Math.round(Math.max(intervalDays, 1) * 1.2)),
      );
    }
    easeFactor = Math.max(MIN_EASE_FACTOR, round2(easeFactor - 0.14));
    nextReviewAt = new Date(now.getTime() + intervalDays * DAY_MS);
  } else if (hint > 0) {
    quality = 4;
    repetitions += 1;
    if (repetitions === 1) {
      intervalDays = 1;
    } else if (repetitions === 2) {
      intervalDays = 4;
    } else {
      intervalDays = Math.min(
        MAX_INTERVAL_DAYS,
        Math.max(1, Math.round(Math.max(intervalDays, 1) * easeFactor)),
      );
    }
    nextReviewAt = new Date(now.getTime() + intervalDays * DAY_MS);
  } else {
    quality = 5;
    repetitions += 1;
    if (repetitions === 1) {
      intervalDays = 2;
    } else if (repetitions === 2) {
      intervalDays = 6;
    } else {
      intervalDays = Math.min(
        MAX_INTERVAL_DAYS,
        Math.max(2, Math.round(Math.max(intervalDays, 2) * easeFactor)),
      );
    }
    easeFactor = Math.min(MAX_EASE_FACTOR, round2(easeFactor + 0.1));
    nextReviewAt = new Date(now.getTime() + intervalDays * DAY_MS);
  }

  return {
    quality,
    intervalDays,
    easeFactor,
    repetitions,
    lapses,
    reviewsTotal,
    reviewsPassed,
    nextReviewAt,
    lastReviewedAt: now,
  };
}

export interface ReviewQueueSortable {
  next_review_at: string;
  lesson_id?: string;
}

/**
 * Ordena itens de revisão por data mais antiga primeiro (mais atrasados no topo)
 * e, opcionalmente, filtra apenas itens vencidos até `now`.
 */
export function sortAndFilterDueReviews<T extends ReviewQueueSortable>(
  items: readonly T[],
  now: Date = new Date(),
  onlyDue = true,
): T[] {
  const nowMs = now.getTime();
  return [...items]
    .filter((item) => {
      if (!onlyDue) return true;
      const dueMs = Date.parse(item.next_review_at);
      return Number.isFinite(dueMs) && dueMs <= nowMs;
    })
    .sort((a, b) => {
      const aMs = Date.parse(a.next_review_at);
      const bMs = Date.parse(b.next_review_at);
      const safeA = Number.isFinite(aMs) ? aMs : Number.MAX_SAFE_INTEGER;
      const safeB = Number.isFinite(bMs) ? bMs : Number.MAX_SAFE_INTEGER;
      if (safeA !== safeB) {
        return safeA - safeB;
      }
      return (a.lesson_id ?? "").localeCompare(b.lesson_id ?? "");
    });
}

export function formatNextReviewLabel(
  nextReviewIso: string,
  now: Date = new Date(),
): string {
  const targetMs = Date.parse(nextReviewIso);
  if (!Number.isFinite(targetMs)) {
    return translateForScreen("review.scheduled");
  }
  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) {
    const overdueDays = Math.floor(Math.abs(diffMs) / DAY_MS);
    if (overdueDays >= 1) {
      return translateForScreen(overdueDays === 1 ? "review.overdueOne" : "review.overdueMany", { count: overdueDays });
    }
    return translateForScreen("review.availableNow");
  }
  const hours = Math.round(diffMs / HOUR_MS);
  if (hours < 24) {
    return translateForScreen("review.inHours", { count: Math.max(1, hours) });
  }
  const days = Math.round(diffMs / DAY_MS);
  return translateForScreen(days === 1 ? "review.inOneDay" : "review.inDays", { count: days });
}

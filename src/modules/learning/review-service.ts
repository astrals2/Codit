import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type {
  CompleteDailyChallengeRpcResult,
  DailyChallengeRpcResult,
  LessonReviewRow,
  LessonReviewScheduleResult,
  TrackDifficulty,
} from "@/lib/supabase/database.types";
import {
  isMissingDatabaseSchemaError,
  mapSupabaseDatabaseError,
} from "@/lib/supabase/errors";
import { assertHasAuthenticatedSession } from "@/lib/supabase/session-guard";
import {
  completeDailyChallengeInputSchema,
  scheduleLessonReviewInputSchema,
  type CompleteDailyChallengeInput,
  type ScheduleLessonReviewInput,
} from "@/modules/learning/learning-schemas";
import { studyDayKey } from "@/modules/learning/study-day";
import {
  LearningServiceError,
  normalizeLessonRow,
  type NormalizedLesson,
  type TrackWithLessonsAndProgress,
} from "@/modules/learning/learning-service";
import { sortAndFilterDueReviews } from "@/modules/learning/spaced-repetition";

export interface DueLessonReviewItem {
  review: LessonReviewRow;
  lesson: NormalizedLesson;
  trackTitle: string;
  trackSlug: string;
  isDue: boolean;
}

export interface DailyChallengeBundle {
  challengeDate: string;
  userLevel: TrackDifficulty;
  xpBonus: number;
  completedToday: boolean;
  completedAt: string | null;
  xpAwardedToday: number;
  trackTitle: string;
  trackSlug: string;
  lesson: NormalizedLesson;
}

export async function listUserLessonReviews(
  userId: string,
  client?: CoditSupabaseClient,
): Promise<LessonReviewRow[]> {
  if (!userId) {
    return [];
  }
  const supabase = client ?? requireSupabaseClient();
  const { data, error } = await supabase
    .from("lesson_reviews")
    .select("*")
    .eq("user_id", userId)
    .order("next_review_at", { ascending: true });

  if (error) {
    if (isMissingDatabaseSchemaError(error)) {
      return [];
    }
    throw new LearningServiceError(
      mapSupabaseDatabaseError(error, {
        table: "lesson_reviews",
        operation: "learning.listUserLessonReviews",
      }),
      false,
    );
  }

  return ((data ?? []) as LessonReviewRow[]).map((row) => ({
    ...row,
    interval_days: Number(row.interval_days) || 1,
    ease_factor: Number(row.ease_factor) || 2.5,
    repetitions: Number(row.repetitions) || 0,
    lapses: Number(row.lapses) || 0,
    reviews_total: Number(row.reviews_total) || 0,
    reviews_passed: Number(row.reviews_passed) || 0,
    last_quality: Number(row.last_quality) || 0,
  }));
}

export function buildDueReviewQueue(
  reviews: readonly LessonReviewRow[],
  tracks: readonly TrackWithLessonsAndProgress[],
  now: Date = new Date(),
): DueLessonReviewItem[] {
  const lessonLookup = new Map<
    string,
    { lesson: NormalizedLesson; trackTitle: string; trackSlug: string }
  >();

  for (const trackItem of tracks) {
    for (const entry of trackItem.lessons) {
      lessonLookup.set(entry.lesson.id, {
        lesson: entry.lesson,
        trackTitle: trackItem.track.title,
        trackSlug: trackItem.track.slug,
      });
    }
  }

  const orderedDue = sortAndFilterDueReviews(reviews, now, true);
  const queue: DueLessonReviewItem[] = [];

  for (const review of orderedDue) {
    const match = lessonLookup.get(review.lesson_id);
    if (!match) {
      continue;
    }
    queue.push({
      review,
      lesson: match.lesson,
      trackTitle: match.trackTitle,
      trackSlug: match.trackSlug,
      isDue: true,
    });
  }

  return queue;
}

export async function scheduleLessonReview(
  input: ScheduleLessonReviewInput,
  client?: CoditSupabaseClient,
): Promise<LessonReviewScheduleResult> {
  const parsed = scheduleLessonReviewInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new LearningServiceError(
      parsed.error.issues[0]?.message ?? "Dados de revisão inválidos.",
    );
  }

  const supabase = client ?? requireSupabaseClient();
  await assertHasAuthenticatedSession(
    supabase,
    (message) => new LearningServiceError(message),
  );

  const { data, error } = await supabase.rpc("schedule_lesson_review", {
    p_lesson_id: parsed.data.lessonId,
    p_passed: parsed.data.passed,
    p_hint_level_used: parsed.data.hintLevelUsed,
    ...(parsed.data.reviewedAt ? { p_reviewed_at: parsed.data.reviewedAt } : {}),
  });

  if (error) {
    const missing = isMissingDatabaseSchemaError(error);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(error, {
        table: "lesson_reviews",
        operation: "learning.scheduleLessonReview",
        silent: true,
      }),
      missing,
    );
  }

  const raw = (data ?? {}) as Partial<LessonReviewScheduleResult>;
  return {
    lesson_id: raw.lesson_id ?? parsed.data.lessonId,
    next_review_at: raw.next_review_at ?? new Date().toISOString(),
    interval_days: Number(raw.interval_days) || 1,
    ease_factor: Number(raw.ease_factor) || 2.5,
    repetitions: Number(raw.repetitions) || 0,
    lapses: Number(raw.lapses) || 0,
    reviews_total: Number(raw.reviews_total) || 1,
    reviews_passed: Number(raw.reviews_passed) || (parsed.data.passed ? 1 : 0),
    last_quality: Number(raw.last_quality) || 0,
    last_reviewed_at: raw.last_reviewed_at ?? new Date().toISOString(),
    newly_unlocked_badges: Array.isArray(raw.newly_unlocked_badges)
      ? raw.newly_unlocked_badges
      : [],
  };
}

export async function getDailyChallenge(
  client?: CoditSupabaseClient,
  dateIso?: string,
): Promise<DailyChallengeBundle | null> {
  const supabase = client ?? requireSupabaseClient();
  const { data, error } = await supabase.rpc(
    "get_daily_challenge",
    dateIso ? { p_date: dateIso } : {},
  );

  if (error) {
    if (isMissingDatabaseSchemaError(error)) {
      return null;
    }
    throw new LearningServiceError(
      mapSupabaseDatabaseError(error, {
        table: "daily_challenge_completions",
        operation: "learning.getDailyChallenge",
        silent: true,
      }),
      false,
    );
  }

  if (!data || typeof data !== "object") {
    return null;
  }

  const raw = data as DailyChallengeRpcResult;
  if (!raw.lesson) {
    return null;
  }

  return {
    challengeDate: raw.challenge_date,
    userLevel: raw.user_level ?? "beginner",
    xpBonus: Number(raw.xp_bonus) || 25,
    completedToday: Boolean(raw.completed_today),
    completedAt: raw.completed_at ?? null,
    xpAwardedToday: Number(raw.xp_awarded_today) || 0,
    trackTitle: raw.track_title ?? "Trilha Codit",
    trackSlug: raw.track_slug ?? "",
    lesson: normalizeLessonRow(raw.lesson),
  };
}

export async function completeDailyChallenge(
  input: CompleteDailyChallengeInput,
  client?: CoditSupabaseClient,
): Promise<CompleteDailyChallengeRpcResult> {
  const parsed = completeDailyChallengeInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new LearningServiceError(
      parsed.error.issues[0]?.message ?? "Dados do desafio diário inválidos.",
    );
  }

  const supabase = client ?? requireSupabaseClient();
  await assertHasAuthenticatedSession(
    supabase,
    (message) => new LearningServiceError(message),
  );

  const { data, error } = await supabase.rpc("complete_daily_challenge", {
    p_lesson_id: parsed.data.lessonId,
    p_code: parsed.data.code,
    p_passed: parsed.data.passed,
    p_passed_cases: parsed.data.passedCases,
    p_total_cases: parsed.data.totalCases,
    p_execution_ms: parsed.data.executionMs,
    p_hint_level_used: parsed.data.hintLevelUsed,
    ...(parsed.data.failedCaseIds !== undefined
      ? { p_failed_case_ids: parsed.data.failedCaseIds }
      : {}),
  });

  if (error) {
    const missing = isMissingDatabaseSchemaError(error);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(error, {
        table: "daily_challenge_completions",
        operation: "learning.completeDailyChallenge",
        silent: true,
      }),
      missing,
    );
  }

  const raw = (data ?? {}) as Partial<CompleteDailyChallengeRpcResult>;
  return {
    passed: Boolean(raw.passed),
    challenge_date: raw.challenge_date ?? studyDayKey(),
    already_claimed: Boolean(raw.already_claimed),
    xp_earned: typeof raw.xp_earned === "number" ? raw.xp_earned : 0,
    xp_total: typeof raw.xp_total === "number" ? raw.xp_total : 0,
    current_streak:
      typeof raw.current_streak === "number" ? raw.current_streak : 0,
    badges: Array.isArray(raw.badges) ? raw.badges : [],
    newly_unlocked_badges: Array.isArray(raw.newly_unlocked_badges)
      ? raw.newly_unlocked_badges
      : [],
    review: raw.review ?? null,
  };
}

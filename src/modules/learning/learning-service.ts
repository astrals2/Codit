import { requireSupabaseClient, type CoditSupabaseClient } from "@/lib/supabase/client";
import { resolveAvatarSrc } from "@/modules/profiles/profile-media-service";
import type {
  FriendsWeeklyXpRankingRow,
  LearningAnalyticsSummaryRpcResult,
  LessonProgressStatus,
  LessonRow,
  RecordLessonAttemptRpcResult,
  TrackDifficulty,
  TrackRow,
  UserLessonProgressRow,
} from "@/lib/supabase/database.types";
import {
  isMissingDatabaseSchemaError,
  mapSupabaseDatabaseError,
} from "@/lib/supabase/errors";
import {
  assertAuthenticatedUserMatches,
  assertHasAuthenticatedSession,
} from "@/lib/supabase/session-guard";
import {
  lessonSlugSchema,
  normalizeLessonHints,
  normalizeLessonTestCases,
  recordLessonAttemptInputSchema,
  lessonHintStateSchema,
  type LessonHint,
  type LessonHintState,
  type LessonTestCase,
  type RecordLessonAttemptInput,
} from "@/modules/learning/learning-schemas";

export interface NormalizedLesson
  extends Omit<LessonRow, "hints" | "test_cases" | "difficulty"> {
  difficulty: TrackDifficulty;
  hints: LessonHint[];
  test_cases: LessonTestCase[];
}

export interface ContinueLearningTarget {
  track: TrackRow;
  lesson: NormalizedLesson;
  status: LessonProgressStatus;
  attemptsCount: number;
  completedInTrack: number;
  totalInTrack: number;
  percentComplete: number;
}

export interface LessonWithProgress {
  lesson: NormalizedLesson;
  progress: UserLessonProgressRow | null;
  status: LessonProgressStatus;
}

export interface TrackWithLessonsAndProgress {
  track: TrackRow;
  lessons: LessonWithProgress[];
  completedCount: number;
  totalCount: number;
  percentComplete: number;
  totalXpAvailable: number;
}

export interface LessonDetailBundle {
  track: TrackRow;
  lesson: NormalizedLesson;
  progress: UserLessonProgressRow | null;
  siblings: LessonWithProgress[];
  previousLessonSlug: string | null;
  nextLessonSlug: string | null;
}

/**
 * Por que uma tentativa não foi salva: `refused` = o servidor avaliou e recusou
 * (reenviar igual não adianta); `temporary` = rede, sessão, servidor fora ou limite
 * por minuto (passa sozinho).
 */
export type AttemptFailure = "refused" | "temporary" | "unknown";

export class LearningServiceError extends Error {
  readonly isMigrationMissing: boolean;
  readonly attemptFailure: AttemptFailure;

  constructor(
    message: string,
    isMigrationMissing = false,
    attemptFailure: AttemptFailure = "unknown",
  ) {
    super(message);
    this.name = "LearningServiceError";
    this.isMigrationMissing = isMigrationMissing;
    this.attemptFailure = attemptFailure;
  }
}

function classifyAttemptFailure(
  error: { code?: string; message?: string },
  status: number | undefined,
): AttemptFailure {
  if (/em pouco tempo/i.test(error.message ?? "")) return "temporary";
  if (/^(P000[12]|2[23])/.test(error.code ?? "")) return "refused";
  const isTransientStatus = !status || status === 401 || status === 429 || status >= 500;
  return isTransientStatus ? "temporary" : "unknown";
}

const PUBLIC_LESSON_COLUMNS =
  "id, track_id, slug, title, summary, content_md, starter_code, language, difficulty, order_index, xp_reward, test_cases, concepts, is_published, created_at, updated_at";

const LEGACY_PUBLIC_LESSON_COLUMNS =
  "id, track_id, slug, title, summary, content_md, starter_code, language, order_index, xp_reward, test_cases, is_published, created_at, updated_at";

function normalizeDifficulty(value: unknown): TrackDifficulty {
  if (value === "intermediate" || value === "advanced") {
    return value;
  }
  return "beginner";
}

export function normalizeLessonRow(
  row: Omit<LessonRow, "solution_code" | "hints"> & {
    solution_code?: string;
    hints?: unknown;
  },
): NormalizedLesson {
  return {
    ...row,
    difficulty: normalizeDifficulty(row.difficulty),
    solution_code: "",
    hints: normalizeLessonHints(row.hints ?? []),
    test_cases: normalizeLessonTestCases(row.test_cases),
  };
}

export function computeTrackProgressSummary(
  lessons: readonly LessonWithProgress[],
): {
  completedCount: number;
  totalCount: number;
  percentComplete: number;
  totalXpAvailable: number;
} {
  const totalCount = lessons.length;
  const completedCount = lessons.filter((item) => item.status === "completed").length;
  const percentComplete =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const totalXpAvailable = lessons.reduce(
    (sum, item) => sum + item.lesson.xp_reward,
    0,
  );
  return {
    completedCount,
    totalCount,
    percentComplete,
    totalXpAvailable,
  };
}

export async function listPublishedTracksWithProgress(
  userId: string | null,
  client?: CoditSupabaseClient,
): Promise<TrackWithLessonsAndProgress[]> {
  const supabase = client ?? requireSupabaseClient();

  const { data: tracksData, error: tracksError } = await supabase
    .from("tracks")
    .select("*")
    .eq("is_published", true)
    .order("order_index", { ascending: true });

  if (tracksError) {
    const missing = isMissingDatabaseSchemaError(tracksError);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(tracksError, {
        table: "tracks",
        operation: "learning.listTracks",
        silent: missing,
      }),
      missing,
    );
  }

  const tracks = (tracksData ?? []) as TrackRow[];
  if (tracks.length === 0) {
    return [];
  }

  const trackIds = tracks.map((t) => t.id);

  let rawLessonsData: unknown[] | null = null;
  let lessonsError: unknown = null;
  {
    const primary = await supabase
      .from("lessons")
      .select(PUBLIC_LESSON_COLUMNS)
      .in("track_id", trackIds)
      .eq("is_published", true)
      .order("order_index", { ascending: true });
    rawLessonsData = primary.data as unknown[] | null;
    lessonsError = primary.error;

    if (lessonsError && isMissingDatabaseSchemaError(lessonsError)) {
      const fallback = await supabase
        .from("lessons")
        .select(LEGACY_PUBLIC_LESSON_COLUMNS)
        .in("track_id", trackIds)
        .eq("is_published", true)
        .order("order_index", { ascending: true });
      rawLessonsData = fallback.data as unknown[] | null;
      lessonsError = fallback.error;
    }
  }

  if (lessonsError) {
    const missing = isMissingDatabaseSchemaError(lessonsError);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(lessonsError, {
        table: "lessons",
        operation: "learning.listLessons",
        silent: missing,
      }),
      missing,
    );
  }

  const normalizedLessons = ((rawLessonsData ?? []) as LessonRow[]).map(
    normalizeLessonRow,
  );

  const progressByLessonId = new Map<string, UserLessonProgressRow>();
  if (userId && normalizedLessons.length > 0) {
    const { data: progressData, error: progressError } = await supabase
      .from("user_lesson_progress")
      .select("*")
      .eq("user_id", userId);

    if (progressError) {
      const missing = isMissingDatabaseSchemaError(progressError);
      if (!missing) {
        mapSupabaseDatabaseError(progressError, {
          table: "user_lesson_progress",
          operation: "learning.listProgress",
        });
      }
    } else {
      for (const row of (progressData ?? []) as UserLessonProgressRow[]) {
        progressByLessonId.set(row.lesson_id, row);
      }
    }
  }

  return tracks.map((track) => {
    const trackLessons: LessonWithProgress[] = normalizedLessons
      .filter((lesson) => lesson.track_id === track.id)
      .sort((a, b) => a.order_index - b.order_index)
      .map((lesson) => {
        const progress = progressByLessonId.get(lesson.id) ?? null;
        return {
          lesson,
          progress,
          status: progress?.status ?? "not_started",
        };
      });

    const summary = computeTrackProgressSummary(trackLessons);
    return {
      track,
      lessons: trackLessons,
      ...summary,
    };
  });
}

export async function getLessonBySlug(
  rawSlug: string,
  userId: string | null,
  client?: CoditSupabaseClient,
): Promise<LessonDetailBundle | null> {
  const parsedSlug = lessonSlugSchema.safeParse(rawSlug);
  if (!parsedSlug.success) {
    return null;
  }

  const supabase = client ?? requireSupabaseClient();

  let useLegacyColumns = false;
  let rawLessonData: unknown = null;
  let lessonError: unknown = null;
  {
    const primary = await supabase
      .from("lessons")
      .select(PUBLIC_LESSON_COLUMNS)
      .eq("slug", parsedSlug.data)
      .eq("is_published", true)
      .maybeSingle();
    rawLessonData = primary.data;
    lessonError = primary.error;

    if (lessonError && isMissingDatabaseSchemaError(lessonError)) {
      useLegacyColumns = true;
      const fallback = await supabase
        .from("lessons")
        .select(LEGACY_PUBLIC_LESSON_COLUMNS)
        .eq("slug", parsedSlug.data)
        .eq("is_published", true)
        .maybeSingle();
      rawLessonData = fallback.data;
      lessonError = fallback.error;
    }
  }

  if (lessonError) {
    const missing = isMissingDatabaseSchemaError(lessonError);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(lessonError, {
        table: "lessons",
        operation: "learning.getLessonBySlug",
        silent: missing,
      }),
      missing,
    );
  }

  if (!rawLessonData) {
    return null;
  }

  const lesson = normalizeLessonRow(rawLessonData as LessonRow);

  const [{ data: trackData, error: trackError }, siblingsResult] =
    await Promise.all([
      supabase
        .from("tracks")
        .select("*")
        .eq("id", lesson.track_id)
        .eq("is_published", true)
        .maybeSingle(),
      useLegacyColumns
        ? supabase
            .from("lessons")
            .select(LEGACY_PUBLIC_LESSON_COLUMNS)
            .eq("track_id", lesson.track_id)
            .eq("is_published", true)
            .order("order_index", { ascending: true })
        : supabase
            .from("lessons")
            .select(PUBLIC_LESSON_COLUMNS)
            .eq("track_id", lesson.track_id)
            .eq("is_published", true)
            .order("order_index", { ascending: true }),
    ]);

  if (trackError || !trackData) {
    if (trackError) {
      throw new LearningServiceError(
        mapSupabaseDatabaseError(trackError, {
          table: "tracks",
          operation: "learning.getLessonTrack",
        }),
        isMissingDatabaseSchemaError(trackError),
      );
    }
    return null;
  }

  const siblingLessons = (
    ((siblingsResult.data as unknown) ?? []) as LessonRow[]
  )
    .map(normalizeLessonRow)
    .sort((a, b) => a.order_index - b.order_index);

  const progressMap = new Map<string, UserLessonProgressRow>();
  if (userId) {
    const { data: progressData } = await supabase
      .from("user_lesson_progress")
      .select("*")
      .eq("user_id", userId);
    for (const row of (progressData ?? []) as UserLessonProgressRow[]) {
      progressMap.set(row.lesson_id, row);
    }
  }

  const siblings: LessonWithProgress[] = siblingLessons.map((item) => {
    const prog = progressMap.get(item.id) ?? null;
    return {
      lesson: item,
      progress: prog,
      status: prog?.status ?? "not_started",
    };
  });

  const currentIdx = siblings.findIndex((item) => item.lesson.id === lesson.id);
  const previousLessonSlug =
    currentIdx > 0 ? (siblings[currentIdx - 1]?.lesson.slug ?? null) : null;
  const nextLessonSlug =
    currentIdx >= 0 && currentIdx < siblings.length - 1
      ? (siblings[currentIdx + 1]?.lesson.slug ?? null)
      : null;

  return {
    track: trackData as TrackRow,
    lesson,
    progress: progressMap.get(lesson.id) ?? null,
    siblings,
    previousLessonSlug,
    nextLessonSlug,
  };
}

/**
 * Dicas da lição; com `openLevel`, abre a próxima. Lista vazia quando a lição não tem dicas,
 * está bloqueada ou o banco ainda não tem a função.
 */
export async function getLessonHints(
  lessonId: string,
  openLevel?: number,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<LessonHintState[]> {
  const { data, error } = await client.rpc("get_lesson_hints", {
    p_lesson_id: lessonId,
    ...(openLevel ? { p_open_level: openLevel } : {}),
  });
  if (error) {
    if (error.code === "PGRST202") return [];
    throw error;
  }
  return lessonHintStateSchema.array().parse(data);
}

export async function recordLessonAttempt(
  input: RecordLessonAttemptInput,
  client?: CoditSupabaseClient,
): Promise<RecordLessonAttemptRpcResult> {
  const parsed = recordLessonAttemptInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new LearningServiceError(
      parsed.error.issues[0]?.message ?? "Dados da tentativa inválidos.",
      false,
      "refused",
    );
  }

  const supabase = client ?? requireSupabaseClient();
  await assertHasAuthenticatedSession(
    supabase,
    (message) => new LearningServiceError(message, false, "temporary"),
  );

  const { data, error, status } = await supabase.rpc("record_lesson_attempt", {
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
        table: "user_lesson_progress",
        operation: "learning.recordLessonAttempt",
        // Quem chama avisa: a tentativa vai para a fila e o aviso muda conforme a causa.
        silent: true,
      }),
      missing,
      classifyAttemptFailure(error, status),
    );
  }

  const raw = (data ?? {}) as Partial<RecordLessonAttemptRpcResult>;
  return {
    status: raw.status ?? (parsed.data.passed ? "completed" : "in_progress"),
    already_completed: Boolean(raw.already_completed),
    xp_earned: typeof raw.xp_earned === "number" ? raw.xp_earned : 0,
    xp_total: typeof raw.xp_total === "number" ? raw.xp_total : 0,
    current_streak:
      typeof raw.current_streak === "number" ? raw.current_streak : 0,
    badges: Array.isArray(raw.badges) ? raw.badges : [],
    newly_unlocked_badges: Array.isArray(raw.newly_unlocked_badges)
      ? raw.newly_unlocked_badges
      : [],
    attempts_count:
      typeof raw.attempts_count === "number" ? raw.attempts_count : 1,
    completed_at: raw.completed_at ?? null,
    review: raw.review ?? null,
  };
}

export async function markOnboardingCompleted(
  userId: string,
  client?: CoditSupabaseClient,
): Promise<void> {
  const supabase = client ?? requireSupabaseClient();
  await assertAuthenticatedUserMatches(
    userId,
    supabase,
    (message) => new LearningServiceError(message),
  );

  const { error } = await supabase
    .from("profiles")
    .update({
      onboarding_completed_at: new Date().toISOString(),
    })
    .eq("id", userId);

  if (error) {
    const missing = isMissingDatabaseSchemaError(error);
    throw new LearningServiceError(
      mapSupabaseDatabaseError(error, {
        table: "profiles",
        operation: "learning.markOnboardingCompleted",
      }),
      missing,
    );
  }
}

export async function getLearningAnalyticsSummary(
  client?: CoditSupabaseClient,
): Promise<LearningAnalyticsSummaryRpcResult | null> {
  const supabase = client ?? requireSupabaseClient();
  const { data, error } = await supabase.rpc("get_learning_analytics_summary");
  if (error || !data) {
    return null;
  }
  return data;
}

async function loadAvatarPaths(
  supabase: CoditSupabaseClient,
  userIds: string[],
): Promise<Map<string, string | null>> {
  if (userIds.length === 0 || typeof supabase.from !== "function") {
    return new Map();
  }
  const { data } = await supabase
    .from("public_profiles")
    .select("id, avatar_path")
    .in("id", userIds);
  return new Map((data ?? []).map((row) => [row.id, row.avatar_path ?? null]));
}

export async function getFriendsWeeklyXpRanking(
  client?: CoditSupabaseClient,
): Promise<FriendsWeeklyXpRankingRow[]> {
  const supabase = client ?? requireSupabaseClient();
  const { data, error } = await supabase.rpc("get_friends_weekly_xp_ranking");
  if (error || !Array.isArray(data)) {
    return [];
  }
  // A RPC só devolve avatar_url; a foto enviada fica em avatar_path.
  const uploads = await loadAvatarPaths(
    supabase,
    data.map((row) => String(row.user_id ?? "")),
  );
  return data.map((row, index) => ({
    rank_position:
      typeof row.rank_position === "number" ? row.rank_position : index + 1,
    user_id: String(row.user_id ?? ""),
    username: String(row.username ?? ""),
    full_name: String(row.full_name ?? "Estudante Codit"),
    avatar_url: resolveAvatarSrc({
      avatar_url: typeof row.avatar_url === "string" ? row.avatar_url : null,
      avatar_path: uploads.get(String(row.user_id ?? "")),
    }),
    weekly_xp: typeof row.weekly_xp === "number" ? row.weekly_xp : 0,
    xp_total: typeof row.xp_total === "number" ? row.xp_total : 0,
    current_streak:
      typeof row.current_streak === "number" ? row.current_streak : 0,
    is_self: Boolean(row.is_self),
  }));
}

export function pickContinueLearningTarget(
  tracks: readonly TrackWithLessonsAndProgress[],
): ContinueLearningTarget | null {
  let hasAnyProgress = false;
  let latestInProgress: {
    trackItem: TrackWithLessonsAndProgress;
    entry: LessonWithProgress;
    ts: number;
  } | null = null;
  let latestCompleted: {
    trackItem: TrackWithLessonsAndProgress;
    ts: number;
  } | null = null;

  for (const trackItem of tracks) {
    for (const entry of trackItem.lessons) {
      if (!entry.progress) {
        continue;
      }
      hasAnyProgress = true;
      const rawDate =
        entry.progress.last_attempt_at ??
        entry.progress.updated_at ??
        entry.progress.completed_at ??
        "";
      const ts = rawDate ? Date.parse(rawDate) || 0 : 0;

      if (entry.status === "in_progress") {
        if (!latestInProgress || ts > latestInProgress.ts) {
          latestInProgress = { trackItem, entry, ts };
        }
      } else if (entry.status === "completed") {
        if (!latestCompleted || ts > latestCompleted.ts) {
          latestCompleted = { trackItem, ts };
        }
      }
    }
  }

  if (!hasAnyProgress) {
    return null;
  }

  if (latestInProgress) {
    const { trackItem, entry } = latestInProgress;
    return {
      track: trackItem.track,
      lesson: entry.lesson,
      status: entry.status,
      attemptsCount: entry.progress?.attempts_count ?? 0,
      completedInTrack: trackItem.completedCount,
      totalInTrack: trackItem.totalCount,
      percentComplete: trackItem.percentComplete,
    };
  }

  if (latestCompleted) {
    const nextInSameTrack = latestCompleted.trackItem.lessons.find(
      (entry) => entry.status !== "completed",
    );
    if (nextInSameTrack) {
      const trackItem = latestCompleted.trackItem;
      return {
        track: trackItem.track,
        lesson: nextInSameTrack.lesson,
        status: nextInSameTrack.status,
        attemptsCount: nextInSameTrack.progress?.attempts_count ?? 0,
        completedInTrack: trackItem.completedCount,
        totalInTrack: trackItem.totalCount,
        percentComplete: trackItem.percentComplete,
      };
    }
  }

  for (const trackItem of tracks) {
    const nextLesson = trackItem.lessons.find(
      (entry) => entry.status !== "completed",
    );
    if (nextLesson) {
      return {
        track: trackItem.track,
        lesson: nextLesson.lesson,
        status: nextLesson.status,
        attemptsCount: nextLesson.progress?.attempts_count ?? 0,
        completedInTrack: trackItem.completedCount,
        totalInTrack: trackItem.totalCount,
        percentComplete: trackItem.percentComplete,
      };
    }
  }

  return null;
}

export async function getContinueLearningLesson(
  userId: string,
  client?: CoditSupabaseClient,
): Promise<ContinueLearningTarget | null> {
  if (!userId) {
    return null;
  }
  const tracks = await listPublishedTracksWithProgress(userId, client);
  return pickContinueLearningTarget(tracks);
}

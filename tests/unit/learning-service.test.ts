import { describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  calculateExpectedXp,
  getBadgeMeta,
  normalizeLessonHints,
  normalizeLessonTestCases,
  recordLessonAttemptInputSchema,
} from "@/modules/learning/learning-schemas";
import {
  computeTrackProgressSummary,
  getFriendsWeeklyXpRanking,
  LearningServiceError,
  pickContinueLearningTarget,
  recordLessonAttempt,
  type LessonWithProgress,
  type TrackWithLessonsAndProgress,
} from "@/modules/learning/learning-service";

describe("learning-schemas & gamification rules", () => {
  it("computes XP with 100% normal, 50% when solution revealed, and 0 on re-submission", () => {
    expect(calculateExpectedXp(50, 0, false)).toBe(50);
    expect(calculateExpectedXp(50, 1, false)).toBe(50);
    expect(calculateExpectedXp(50, 2, false)).toBe(50);
    expect(calculateExpectedXp(50, 3, false)).toBe(25);
    expect(calculateExpectedXp(50, 0, true)).toBe(0);
    expect(calculateExpectedXp(50, 3, true)).toBe(0);
  });

  it("normalizes and sorts Octopy hints by progressive level", () => {
    const hints = normalizeLessonHints([
      { level: 3, title: "Solução", content: "Código final" },
      { level: 1, title: "Conceito", content: "Ideia inicial" },
      { level: 99, title: "Inválido", content: "Ignorado" },
      { level: 2, title: "Pista", content: "Passo intermediário" },
    ]);

    expect(hints.map((h) => h.level)).toEqual([1, 2, 3]);
  });

  it("normalizes valid test cases and filters malformed entries", () => {
    const cases = normalizeLessonTestCases([
      { id: "c1", label: "Ok", expression: "f(1)", expected: 2 },
      { id: "", label: "Bad", expression: "f(1)", expected: 2 },
    ]);
    expect(cases).toHaveLength(1);
    expect(cases[0]?.id).toBe("c1");
  });

  it("returns known badge metadata and safe fallback for unknown badges", () => {
    expect(getBadgeMeta("first_lesson").label).toBe("Primeiro Código");
    expect(getBadgeMeta("js_fundamentals_complete").label).toBe("Base JS Completa");
    expect(getBadgeMeta("custom_badge").label).toBe("custom_badge");
  });

  it("validates recordLessonAttemptInputSchema bounds", () => {
    const valid = recordLessonAttemptInputSchema.safeParse({
      lessonId: "550e8400-e29b-41d4-a716-446655440000",
      code: "function saudar(n){return n;}",
      passed: true,
      passedCases: 3,
      totalCases: 3,
      executionMs: 14,
      hintLevelUsed: 1,
    });
    expect(valid.success).toBe(true);

    const invalidHint = recordLessonAttemptInputSchema.safeParse({
      lessonId: "550e8400-e29b-41d4-a716-446655440000",
      code: "x",
      passed: true,
      passedCases: 1,
      totalCases: 1,
      hintLevelUsed: 5,
    });
    expect(invalidHint.success).toBe(false);
  });
});

describe("learning-service", () => {
  it("computes track completion percentage and XP sum accurately", () => {
    const items = [
      { lesson: { xp_reward: 50 }, status: "completed" },
      { lesson: { xp_reward: 60 }, status: "completed" },
      { lesson: { xp_reward: 70 }, status: "in_progress" },
      { lesson: { xp_reward: 80 }, status: "not_started" },
    ] as unknown as LessonWithProgress[];

    const summary = computeTrackProgressSummary(items);
    expect(summary).toEqual({
      completedCount: 2,
      totalCount: 4,
      percentComplete: 50,
      totalXpAvailable: 260,
    });
  });

  it("calls record_lesson_attempt RPC and preserves non-duplicate XP on re-submit", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          status: "completed",
          already_completed: false,
          xp_earned: 50,
          xp_total: 50,
          current_streak: 1,
          badges: ["first_lesson", "no_hint_solver"],
          newly_unlocked_badges: ["first_lesson", "no_hint_solver"],
          attempts_count: 1,
          completed_at: "2026-11-26T20:00:00.000Z",
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          status: "completed",
          already_completed: true,
          xp_earned: 0,
          xp_total: 50,
          current_streak: 1,
          badges: ["first_lesson", "no_hint_solver"],
          newly_unlocked_badges: [],
          attempts_count: 2,
          completed_at: "2026-11-26T20:00:00.000Z",
        },
        error: null,
      });

    const fakeClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "user-1" } } },
          error: null,
        }),
      },
      rpc,
    } as unknown as CoditSupabaseClient;

    const first = await recordLessonAttempt(
      {
        lessonId: "550e8400-e29b-41d4-a716-446655440000",
        code: "function saudar(n){return `Olá, ${n}!`;}",
        passed: true,
        passedCases: 3,
        totalCases: 3,
        executionMs: 9,
        hintLevelUsed: 0,
      },
      fakeClient,
    );
    expect(first.xp_earned).toBe(50);
    expect(first.already_completed).toBe(false);

    const second = await recordLessonAttempt(
      {
        lessonId: "550e8400-e29b-41d4-a716-446655440000",
        code: "function saudar(n){return `Olá, ${n}!`;}",
        passed: true,
        passedCases: 3,
        totalCases: 3,
        executionMs: 8,
        hintLevelUsed: 0,
      },
      fakeClient,
    );
    expect(second.xp_earned).toBe(0);
    expect(second.xp_total).toBe(50);
    expect(second.already_completed).toBe(true);
  });

  it("diz se vale reenviar a tentativa que o servidor não registrou", async () => {
    const failWith = async (error: { code?: string; message: string }, status: number) => {
      const client = {
        rpc: vi.fn().mockResolvedValue({ data: null, error, status }),
      } as unknown as Parameters<typeof recordLessonAttempt>[1];
      const input = {
        lessonId: "550e8400-e29b-41d4-a716-446655440000",
        code: "function saudar(n){return n;}",
        passed: true,
        passedCases: 1,
        totalCases: 1,
        executionMs: 1,
        hintLevelUsed: 0,
      };
      return recordLessonAttempt(input, client).then(
        () => "salva",
        (err: LearningServiceError) => err.attemptFailure,
      );
    };
    expect(await failWith({ code: "P0001", message: "Submissão inconsistente para conclusão da lição." }, 400)).toBe("refused");
    expect(await failWith({ code: "P0002", message: "Lição não encontrada ou não publicada." }, 400)).toBe("refused");
    expect(
      await failWith({ code: "P0001", message: "Muitas lições concluídas em pouco tempo. Espere alguns minutos e envie de novo." }, 400),
    ).toBe("temporary");
    expect(await failWith({ message: "TypeError: Failed to fetch" }, 0)).toBe("temporary");
    expect(await failWith({ message: "boom" }, 503)).toBe("temporary");
    expect(await failWith({ code: "PGRST303", message: "JWT expired" }, 401)).toBe("temporary");
    expect(await failWith({ code: "42501", message: "permission denied" }, 403)).toBe("unknown");
  });

  it("throws LearningServiceError on invalid lessonId before hitting Supabase", async () => {
    await expect(
      recordLessonAttempt({
        lessonId: "not-a-uuid",
        code: "1",
        passed: false,
        passedCases: 0,
        totalCases: 1,
        executionMs: 0,
        hintLevelUsed: 0,
      }),
    ).rejects.toBeInstanceOf(LearningServiceError);
  });

  it("picks continue-learning target only for users with progress (C4)", () => {
    const baseTrack = {
      id: "t1",
      slug: "fundamentos-javascript",
      title: "Fundamentos de JavaScript",
      description: "",
      category: "programming",
      level: "beginner",
      difficulty: "beginner" as const,
      language: "javascript",
      estimated_minutes: 50,
      order_index: 1,
      is_published: true,
      created_at: "",
      updated_at: "",
    };

    const makeLesson = (id: string, slug: string) => ({
      id,
      track_id: "t1",
      slug,
      title: slug,
      summary: "Resumo",
      content_md: "",
      starter_code: "",
      solution_code: "",
      language: "javascript",
      difficulty: "beginner" as const,
      assertions_json: [],
      estimated_minutes: 10,
      order_index: 1,
      xp_reward: 50,
      hints: [],
      test_cases: [],
      is_published: true,
      created_at: "",
      updated_at: "",
    });

    // Novo usuário sem progresso -> null (exibe FirstStepsCard)
    const freshTracks: TrackWithLessonsAndProgress[] = [
      {
        track: baseTrack,
        lessons: [
          { lesson: makeLesson("l1", "licao-1"), progress: null, status: "not_started" },
        ],
        completedCount: 0,
        totalCount: 1,
        percentComplete: 0,
        totalXpAvailable: 50,
      },
    ];
    expect(pickContinueLearningTarget(freshTracks)).toBeNull();

    // Usuário com lição em andamento -> retorna a mais recente in_progress
    const inProgressTracks: TrackWithLessonsAndProgress[] = [
      {
        track: baseTrack,
        lessons: [
          {
            lesson: makeLesson("l1", "licao-1"),
            status: "completed",
            progress: {
              user_id: "u1",
              lesson_id: "l1",
              status: "completed",
              best_code: "ok",
              attempts_count: 1,
              max_hint_level_used: 0,
              hints_opened: 0,
              xp_awarded: 50,
              completed_at: "2026-12-01T10:00:00.000Z",
              last_attempt_at: "2026-12-01T10:00:00.000Z",
              created_at: "",
              updated_at: "2026-12-01T10:00:00.000Z",
            },
          },
          {
            lesson: makeLesson("l2", "licao-2"),
            status: "in_progress",
            progress: {
              user_id: "u1",
              lesson_id: "l2",
              status: "in_progress",
              best_code: null,
              attempts_count: 2,
              max_hint_level_used: 0,
              hints_opened: 0,
              xp_awarded: 0,
              completed_at: null,
              last_attempt_at: "2026-12-03T09:00:00.000Z",
              created_at: "",
              updated_at: "2026-12-03T09:00:00.000Z",
            },
          },
        ],
        completedCount: 1,
        totalCount: 2,
        percentComplete: 50,
        totalXpAvailable: 100,
      },
    ];
    const target = pickContinueLearningTarget(inProgressTracks);
    expect(target?.lesson.slug).toBe("licao-2");
    expect(target?.status).toBe("in_progress");
    expect(target?.percentComplete).toBe(50);
  });

  it("loads weekly friend XP ranking via RPC without exposing PII (C2)", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          rank_position: 1,
          user_id: "u2",
          username: "bia.py",
          full_name: "Bia",
          avatar_url: null,
          weekly_xp: 180,
          xp_total: 420,
          current_streak: 4,
          is_self: false,
        },
      ],
      error: null,
    });
    const rows = await getFriendsWeeklyXpRanking({
      rpc,
    } as unknown as CoditSupabaseClient);
    expect(rpc).toHaveBeenCalledWith("get_friends_weekly_xp_ranking");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.weekly_xp).toBe(180);
    expect(rows[0]).not.toHaveProperty("email");
  });
});

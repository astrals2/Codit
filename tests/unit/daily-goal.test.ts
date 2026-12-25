import { describe, expect, it } from "vitest";

import {
  buildStudyWeek,
  computeDailyGoalSnapshot,
  countLessonsDoneOn,
  DEFAULT_DAILY_GOAL,
  normalizeDailyGoal,
  normalizeDailyGoalPrefs,
} from "@/modules/learning/daily-goal";
import { effectiveStreak, localDayKey, nextStreakCutoff } from "@/modules/learning/study-day";

const SP = "America/Sao_Paulo";

describe("meta diária: escolha", () => {
  it("aceita só 1, 3 ou 5 e cai no padrão 3", () => {
    expect(DEFAULT_DAILY_GOAL).toBe(3);
    expect(normalizeDailyGoal(1)).toBe(1);
    expect(normalizeDailyGoal(5)).toBe(5);
    expect(normalizeDailyGoal("5")).toBe(5);
    expect(normalizeDailyGoal(2)).toBe(3);
    expect(normalizeDailyGoal(null)).toBe(3);
  });

  it("guarda a meta por conta e descarta lixo", () => {
    const prefs = normalizeDailyGoalPrefs({
      byUser: { a: 5, b: 7, c: "1" },
    });
    expect(prefs.byUser).toEqual({ a: 5, c: 1 });
    expect(normalizeDailyGoalPrefs("x").byUser).toEqual({});
  });
});

describe("meta diária: dia local", () => {
  it("usa o fuso para decidir o dia", () => {
    const instant = new Date("2026-12-10T02:30:00Z");
    expect(localDayKey(instant, "UTC")).toBe("2026-12-10");
    expect(localDayKey(instant, SP)).toBe("2026-12-09");
  });

  it("conta lições distintas aprovadas no dia e ignora repetição", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    const submissions = [
      { lesson_id: "a", created_at: "2026-12-10T12:00:00Z" },
      { lesson_id: "a", created_at: "2026-12-10T13:00:00Z" },
      { lesson_id: "b", created_at: "2026-12-10T14:00:00Z" },
      { lesson_id: "c", created_at: "2026-12-09T14:00:00Z" },
    ];
    expect(countLessonsDoneOn(submissions, now, SP)).toBe(2);
  });

  it("vira o dia à meia-noite local, não à meia-noite UTC", () => {
    // 23:30 em São Paulo do dia 9 = 02:30 UTC do dia 10.
    const lateNight = { lesson_id: "a", created_at: "2026-12-10T02:30:00Z" };
    const morningSp = new Date("2026-12-10T12:00:00Z");
    expect(countLessonsDoneOn([lateNight], morningSp, SP)).toBe(0);
    expect(countLessonsDoneOn([lateNight], morningSp, "UTC")).toBe(1);

    const beforeMidnightSp = new Date("2026-12-10T02:50:00Z");
    expect(countLessonsDoneOn([lateNight], beforeMidnightSp, SP)).toBe(1);
  });

  it("ignora datas inválidas", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    expect(
      countLessonsDoneOn([{ lesson_id: "a", created_at: "não é data" }], now, SP),
    ).toBe(0);
  });
});

describe("meta diária: semana e sequência", () => {
  it("monta 7 dias terminando hoje com os dias estudados", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    const week = buildStudyWeek(
      [
        { lesson_id: "a", created_at: "2026-12-10T12:00:00Z" },
        { lesson_id: "b", created_at: "2026-12-08T12:00:00Z" },
        { lesson_id: "c", created_at: "2026-12-01T12:00:00Z" },
      ],
      now,
      SP,
    );
    expect(week.map((day) => day.date)).toEqual([
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ]);
    expect(week.filter((day) => day.studied).map((day) => day.date)).toEqual([
      "2026-12-08",
      "2026-12-10",
    ]);
    expect(week.at(-1)?.today).toBe(true);
    expect(week[0]?.today).toBe(false);
    // 10/12/2026 é quinta-feira.
    expect(week.at(-1)?.weekday).toBe(4);
  });

  it("atravessa a virada do mês e do ano", () => {
    const week = buildStudyWeek([], new Date("2027-01-02T12:00:00Z"), "UTC");
    expect(week[0]?.date).toBe("2026-12-27");
    expect(week.at(-1)?.date).toBe("2027-01-02");
  });

  it("sequência só vale com atividade hoje ou ontem", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    expect(effectiveStreak(4, "2026-12-10", now)).toBe(4);
    expect(effectiveStreak(4, "2026-12-09", now)).toBe(4);
    expect(effectiveStreak(4, "2026-12-07", now)).toBe(0);
    expect(effectiveStreak(4, null, now)).toBe(0);
    expect(effectiveStreak(-2, "2026-12-10", now)).toBe(0);
  });

  it("a sequência fecha à meia-noite de Brasília, não às 21h", () => {
    const midnight = "2026-12-11T03:00:00.000Z";
    expect(nextStreakCutoff(new Date("2026-12-10T15:00:00Z")).toISOString()).toBe(midnight);
    // 22:00 em Brasília já é dia 11 em UTC.
    expect(nextStreakCutoff(new Date("2026-12-11T01:00:00Z")).toISOString()).toBe(midnight);
    expect(nextStreakCutoff(new Date(midnight)).toISOString()).toBe("2026-12-12T03:00:00.000Z");
  });

  it("quem estudou ontem ainda tem sequência às 22h de hoje", () => {
    const tonight = new Date("2026-12-11T01:00:00Z");
    expect(effectiveStreak(4, "2026-12-09", tonight)).toBe(4);
    expect(effectiveStreak(4, "2026-12-08", tonight)).toBe(0);
    // Enquanto o servidor não for atualizado, ele grava o dia seguinte depois das 21h.
    expect(effectiveStreak(4, "2026-12-11", tonight)).toBe(4);
  });
});

describe("meta diária: snapshot", () => {
  const now = new Date("2026-12-10T15:00:00Z");

  it("estado zero", () => {
    const snapshot = computeDailyGoalSnapshot({
      goal: 3,
      submissions: [],
      streak: 0,
      lastActivityDate: null,
      now,
      timeZone: SP,
    });
    expect(snapshot).toMatchObject({
      version: 1,
      goal: 3,
      done: 0,
      remaining: 3,
      reached: false,
      streak: 0,
      streakAtRisk: false,
      studiedToday: false,
      dayKey: "2026-12-10",
    });
    expect(snapshot.week).toHaveLength(7);
  });

  it("parcial com sequência em risco", () => {
    const snapshot = computeDailyGoalSnapshot({
      goal: 3,
      submissions: [{ lesson_id: "a", created_at: "2026-12-10T02:30:00Z" }],
      streak: 5,
      lastActivityDate: "2026-12-09",
      now,
      timeZone: SP,
    });
    // A lição das 23:30 locais do dia 9 não conta para hoje.
    expect(snapshot.done).toBe(0);
    expect(snapshot.streakAtRisk).toBe(true);
    expect(snapshot.streakClosesAt).toBe("2026-12-11T03:00:00.000Z");
  });

  it("meta batida não passa de 100% e não fica negativa", () => {
    const snapshot = computeDailyGoalSnapshot({
      goal: 1,
      submissions: [
        { lesson_id: "a", created_at: "2026-12-10T12:00:00Z" },
        { lesson_id: "b", created_at: "2026-12-10T13:00:00Z" },
      ],
      streak: 2,
      lastActivityDate: "2026-12-10",
      now,
      timeZone: SP,
    });
    expect(snapshot).toMatchObject({
      done: 2,
      remaining: 0,
      reached: true,
      studiedToday: true,
      streakAtRisk: false,
    });
  });
});

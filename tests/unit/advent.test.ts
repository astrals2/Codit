import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ADVENT_SEASON,
  computeSeasonProgress,
  isSeasonCardVisible,
  isSeasonDayUnlocked,
  seasonDayHref,
  seasonWindow,
  type SeasonConfig,
} from "@/modules/learning/advent";

describe("Advento: configuração", () => {
  it("tem 24 desafios, um por dia, sem lição repetida", () => {
    expect(ADVENT_SEASON.challenges).toHaveLength(24);
    expect(ADVENT_SEASON.challenges.map((item) => item.day)).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    );
    const slugs = new Set(ADVENT_SEASON.challenges.map((item) => item.slug));
    expect(slugs.size).toBe(24);
  });

  it("só usa lições publicadas que existem em content/tracks, em várias linguagens", () => {
    const dir = path.resolve(__dirname, "../../content/tracks");
    const lessons = new Map<string, { language: string; is_published?: boolean }>();
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
      const track = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as {
        is_published?: boolean;
        lessons: Array<{ slug: string; language: string; is_published?: boolean }>;
      };
      if (track.is_published === false) {
        continue;
      }
      for (const lesson of track.lessons) {
        lessons.set(lesson.slug, lesson);
      }
    }
    for (const challenge of ADVENT_SEASON.challenges) {
      const lesson = lessons.get(challenge.slug);
      expect(lesson, challenge.slug).toBeDefined();
      expect(lesson?.is_published, challenge.slug).not.toBe(false);
      expect(lesson?.language).toBe(challenge.language);
    }
    const languages = new Set(ADVENT_SEASON.challenges.map((item) => item.language));
    expect(languages.size).toBeGreaterThanOrEqual(5);
  });
});

describe("Advento: liberação por data local", () => {
  it("dia N abre à meia-noite local de N de dezembro", () => {
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 10, new Date(2026, 11, 9, 23, 59))).toBe(false);
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 10, new Date(2026, 11, 10, 0, 0))).toBe(true);
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 1, new Date(2026, 11, 1, 8))).toBe(true);
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 24, new Date(2026, 11, 31))).toBe(true);
  });

  it("nada abre antes de dezembro nem no ano seguinte", () => {
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 1, new Date(2026, 10, 30, 23, 59))).toBe(false);
    expect(isSeasonDayUnlocked(ADVENT_SEASON, 1, new Date(2027, 0, 2))).toBe(false);
  });

  it("card no início só de 1 a 31 de dezembro", () => {
    expect(isSeasonCardVisible(ADVENT_SEASON, new Date(2026, 10, 30))).toBe(false);
    expect(isSeasonCardVisible(ADVENT_SEASON, new Date(2026, 11, 1))).toBe(true);
    expect(isSeasonCardVisible(ADVENT_SEASON, new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(isSeasonCardVisible(ADVENT_SEASON, new Date(2027, 0, 1))).toBe(false);
  });

  it("a janela de conclusão é o mês da temporada no ano corrente", () => {
    const window = seasonWindow(ADVENT_SEASON, new Date(2026, 11, 10));
    expect(window.start.getTime()).toBe(new Date(2026, 11, 1).getTime());
    expect(window.end.getTime()).toBe(new Date(2027, 0, 1).getTime());
  });
});

describe("Advento: progresso", () => {
  it("conta só dias liberados e marca o dia de hoje", () => {
    const now = new Date(2026, 11, 10, 15);
    const done = [
      ADVENT_SEASON.challenges[0]!.slug,
      ADVENT_SEASON.challenges[4]!.slug,
      // Dia 20 ainda fechado: não conta mesmo aprovado.
      ADVENT_SEASON.challenges[19]!.slug,
    ];
    const progress = computeSeasonProgress(ADVENT_SEASON, done, now);
    expect(progress.total).toBe(24);
    expect(progress.unlocked).toBe(10);
    expect(progress.completed).toBe(2);
    expect(progress.todayDay).toBe(10);
    expect(progress.days[9]).toMatchObject({ day: 10, today: true, unlocked: true });
    expect(progress.days[19]).toMatchObject({ unlocked: false, completed: false });
    expect(progress.days[0]?.completed).toBe(true);
  });

  it("fora da temporada não há dia de hoje nem liberados", () => {
    const progress = computeSeasonProgress(ADVENT_SEASON, [], new Date(2026, 10, 15));
    expect(progress.todayDay).toBeNull();
    expect(progress.unlocked).toBe(0);
  });

  it("depois do dia 24, todos liberados e nenhum é hoje", () => {
    const progress = computeSeasonProgress(ADVENT_SEASON, [], new Date(2026, 11, 28));
    expect(progress.unlocked).toBe(24);
    expect(progress.todayDay).toBeNull();
  });

  it("sem data local (HTML estático), tudo fechado em qualquer fuso", () => {
    const progress = computeSeasonProgress(ADVENT_SEASON, [ADVENT_SEASON.challenges[0]!.slug], null);
    expect(progress).toMatchObject({ unlocked: 0, completed: 0, todayDay: null });
  });

  it("serve para outras temporadas (configuração genérica)", () => {
    const season: SeasonConfig = {
      id: "junina",
      month: 6,
      cardDays: { from: 10, to: 20 },
      challenges: [
        { day: 12, slug: "a", title: "A", language: "python" },
        { day: 15, slug: "b", title: "B", language: "sql" },
      ],
    };
    expect(isSeasonCardVisible(season, new Date(2026, 5, 9))).toBe(false);
    expect(isSeasonCardVisible(season, new Date(2026, 5, 10))).toBe(true);
    const progress = computeSeasonProgress(season, ["a"], new Date(2026, 5, 15));
    expect(progress).toMatchObject({ total: 2, unlocked: 2, completed: 1, todayDay: 15 });
  });

  it("link da lição usa o slug", () => {
    expect(seasonDayHref({ slug: "pp-variaveis" })).toBe("/trilhas/licao?slug=pp-variaveis");
  });
});

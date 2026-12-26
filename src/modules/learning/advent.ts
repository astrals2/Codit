// Temporadas de desafios por data (genérico) e o Advento do Codit (1 a 24 de
// dezembro). Dia N abre à meia-noite local de N do mês da temporada; um dia
// conta como feito quando a lição foi aprovada dentro do mês da temporada no
// ano corrente (exercise_submissions, RLS do próprio dono, sem migração).

import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import type { LessonLanguage } from "@/modules/learning/lesson-language-meta";

export interface SeasonChallenge {
  /** Dia do mês em que o desafio abre. */
  day: number;
  /** Slug de uma lição publicada em content/tracks. */
  slug: string;
  /** Título da lição (cópia para a grade funcionar sem rede e para visitantes). */
  title: string;
  language: LessonLanguage;
}

export interface SeasonConfig {
  id: string;
  /** Mês da temporada, 1 a 12. */
  month: number;
  /** Dias do mês em que o card aparece no início. */
  cardDays: { from: number; to: number };
  challenges: readonly SeasonChallenge[];
}

export const ADVENT_SEASON: SeasonConfig = {
  id: "advento",
  month: 12,
  cardDays: { from: 1, to: 31 },
  // Do iniciante ao intermediário, alternando linguagens.
  challenges: [
    { day: 1, slug: "pp-variaveis", title: "Variáveis: caixas com nome", language: "python" },
    { day: 2, slug: "jsb-ingresso-cinema", title: "O ingresso com meia-entrada", language: "javascript" },
    { day: 3, slug: "htb-receita-titulos-listas", title: "A receita do bolo de cenoura", language: "html" },
    { day: 4, slug: "sqb-select-cardapio", title: "O cardápio da cantina", language: "sql" },
    { day: 5, slug: "dia-semaforo", title: "O semáforo da esquina", language: "python" },
    { day: 6, slug: "tsb-frete-tipado", title: "O frete com tipos", language: "typescript" },
    { day: 7, slug: "cot-frete-gratis", title: "Frete grátis", language: "javascript" },
    { day: 8, slug: "pyx-iniciais-nome", title: "As iniciais da assinatura", language: "python" },
    { day: 9, slug: "csl-flex-centralizar", title: "O palco do show de talentos", language: "html" },
    { day: 10, slug: "jsr-convidados-includes", title: "Está na lista de convidados?", language: "javascript" },
    { day: 11, slug: "sqb-like-agenda", title: "Procurando na agenda", language: "sql" },
    { day: 12, slug: "pyl-ranking-gincana", title: "Pódio e o resto da gincana", language: "python" },
    { day: 13, slug: "tsb-status-pedido", title: "O caminho do pedido", language: "typescript" },
    { day: 14, slug: "jsb-tabuada", title: "A tabuada que se escreve sozinha", language: "javascript" },
    { day: 15, slug: "sqm-insert-matricula", title: "Matriculando alunos novos", language: "sql" },
    { day: 16, slug: "alg-fizzbuzz", title: "Bip, Bop, BipBop", language: "javascript" },
    { day: 17, slug: "pyd-alergias-conjuntos", title: "O prato tem alergênico?", language: "python" },
    { day: 18, slug: "jst-numeros-romanos", title: "O relógio da praça em romanos", language: "javascript" },
    { day: 19, slug: "sqj-inner-join-turmas", title: "Em que turma cada aluno está", language: "sql" },
    { day: 20, slug: "tsi-agrupar-generico", title: "O quadro de tarefas agrupado", language: "typescript" },
    { day: 21, slug: "pyi-compreensao-aprovados", title: "Quem passou direto", language: "python" },
    { day: 22, slug: "dom-tema-escuro", title: "O botão de modo escuro", language: "html" },
    { day: 23, slug: "alg-validar-parenteses", title: "Ponte de parênteses", language: "javascript" },
    { day: 24, slug: "jsi-cofrinho-closure", title: "O cofrinho que ninguém abre", language: "javascript" },
  ],
};

export interface SeasonDayState {
  day: number;
  challenge: SeasonChallenge;
  unlocked: boolean;
  completed: boolean;
  today: boolean;
}

export interface SeasonProgress {
  days: SeasonDayState[];
  total: number;
  unlocked: number;
  completed: number;
  /** Dia de hoje se houver desafio para ele; senão null. */
  todayDay: number | null;
}

function isSeasonMonth(season: SeasonConfig, now: Date): boolean {
  return now.getMonth() + 1 === season.month;
}

/** Abre à meia-noite local do dia `day` do mês da temporada, no ano corrente. */
export function isSeasonDayUnlocked(season: SeasonConfig, day: number, now: Date = new Date()): boolean {
  return isSeasonMonth(season, now) && now.getDate() >= day;
}

export function isSeasonCardVisible(season: SeasonConfig, now: Date = new Date()): boolean {
  const date = now.getDate();
  return isSeasonMonth(season, now) && date >= season.cardDays.from && date <= season.cardDays.to;
}

/** Mês da temporada no ano corrente, em horário local: [start, end). */
export function seasonWindow(season: SeasonConfig, now: Date = new Date()): { start: Date; end: Date } {
  return {
    start: new Date(now.getFullYear(), season.month - 1, 1),
    end: new Date(now.getFullYear(), season.month, 1),
  };
}

export function seasonDayHref(challenge: Pick<SeasonChallenge, "slug">): string {
  return `/trilhas/licao?slug=${encodeURIComponent(challenge.slug)}`;
}

/** `now` nulo (HTML estático, sem data local) deixa todos os dias fechados. */
export function computeSeasonProgress(
  season: SeasonConfig,
  completedSlugs: Iterable<string>,
  now: Date | null = new Date(),
): SeasonProgress {
  const done = new Set(completedSlugs);
  const days = [...season.challenges]
    .sort((a, b) => a.day - b.day)
    .map((challenge): SeasonDayState => {
      const unlocked = now !== null && isSeasonDayUnlocked(season, challenge.day, now);
      return {
        day: challenge.day,
        challenge,
        unlocked,
        // Dia fechado não conta, mesmo com a lição já aprovada.
        completed: unlocked && done.has(challenge.slug),
        today: unlocked && now.getDate() === challenge.day,
      };
    });
  return {
    days,
    total: days.length,
    unlocked: days.filter((item) => item.unlocked).length,
    completed: days.filter((item) => item.completed).length,
    todayDay: days.find((item) => item.today)?.day ?? null,
  };
}

/** Slugs da temporada aprovados no mês da temporada deste ano. */
export async function fetchCompletedSeasonSlugs(
  userId: string,
  client: CoditSupabaseClient,
  season: SeasonConfig = ADVENT_SEASON,
  now: Date = new Date(),
): Promise<Set<string>> {
  await assertAuthenticatedUserMatches(userId, client, (message) => new Error(message));
  const slugs = season.challenges.map((item) => item.slug);
  const { data: lessons, error: lessonsError } = await client
    .from("lessons")
    .select("id, slug")
    .in("slug", slugs);
  if (lessonsError || !lessons || lessons.length === 0) {
    return new Set();
  }
  const slugById = new Map(lessons.map((lesson) => [lesson.id, lesson.slug]));
  const { start, end } = seasonWindow(season, now);
  const { data: submissions, error } = await client
    .from("exercise_submissions")
    .select("lesson_id")
    .eq("user_id", userId)
    .eq("passed", true)
    .in("lesson_id", [...slugById.keys()])
    .gte("created_at", start.toISOString())
    .lt("created_at", end.toISOString())
    .limit(1000);
  if (error || !submissions) {
    return new Set();
  }
  const done = new Set<string>();
  for (const row of submissions) {
    const slug = slugById.get(row.lesson_id);
    if (slug) {
      done.add(slug);
    }
  }
  return done;
}

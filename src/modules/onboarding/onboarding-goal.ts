import { TUTORIAL_FIRST_LESSON_HREF } from "@/modules/learning/track-unlock";

export const ONBOARDING_GOALS = ["start", "build", "friends", "teach"] as const;
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number];

/** Primeiro passo de cada objetivo. A escolha não altera XP, travas nem certificados. */
export const ONBOARDING_GOAL_HREF: Record<OnboardingGoal, string> = {
  start: TUTORIAL_FIRST_LESSON_HREF,
  build: "/projetos",
  friends: "/comunidade",
  teach: "/turmas",
};

const keyFor = (userId: string) => `codit:onboarding-goal:v1:${userId}`;

/** A resposta fica no aparelho: serve só para não perguntar de novo. */
export function isGoalAnswered(userId: string): boolean {
  try {
    return window.localStorage.getItem(keyFor(userId)) !== null;
  } catch {
    // Sem armazenamento a pergunta voltaria a cada visita: melhor não insistir.
    return true;
  }
}

export function answerGoal(userId: string, goal: OnboardingGoal | "skipped"): void {
  try {
    window.localStorage.setItem(keyFor(userId), goal);
  } catch {
    // Nada a guardar.
  }
}

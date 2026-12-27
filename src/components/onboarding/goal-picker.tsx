"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlacementPicker } from "@/components/onboarding/placement-picker";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/modules/auth/auth-provider";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  answerGoal,
  isGoalAnswered,
  ONBOARDING_GOAL_HREF,
  ONBOARDING_GOALS,
  type OnboardingGoal,
} from "@/modules/onboarding/onboarding-goal";

/** Primeira visita com conta: uma pergunta, que leva direto ao lugar certo. Quem já programa escolhe a linguagem. */
export function GoalPicker({ userId }: { userId: string }) {
  const { t } = useI18n();
  const { profile } = useAuth();
  const router = useRouter();
  const [answered, setAnswered] = useState(() => isGoalAnswered(userId));
  const [askingLevel, setAskingLevel] = useState(false);
  if (answered || !profile || profile.onboarding_completed_at || (profile.xp_total ?? 0) > 0) {
    return null;
  }

  function choose(goal: OnboardingGoal | "skipped") {
    answerGoal(userId, goal);
    if (goal === "build") {
      setAskingLevel(true);
      return;
    }
    setAnswered(true);
    if (goal !== "skipped") router.push(ONBOARDING_GOAL_HREF[goal]);
  }

  if (askingLevel) return <PlacementPicker onDismiss={() => setAnswered(true)} />;

  return (
    <section
      aria-labelledby="goal-picker-title"
      className="space-y-4 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="goal-picker-title" className="text-base font-semibold text-[var(--text-primary)]">
          {t("onboarding.goal.title")}
        </h2>
        <Button variant="ghost" className="min-h-11 shrink-0" onClick={() => choose("skipped")}>
          {t("onboarding.goal.skip")}
        </Button>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {ONBOARDING_GOALS.map((goal) => (
          <li key={goal}>
            <button
              type="button"
              onClick={() => choose(goal)}
              className="flex h-full min-h-16 w-full flex-col items-start gap-0.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3 text-left transition-colors hover:border-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {t(`onboarding.goal.${goal}` as TranslationKey)}
              </span>
              <span className="text-sm text-[var(--text-secondary)]">
                {t(`onboarding.goal.${goal}Detail` as TranslationKey)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

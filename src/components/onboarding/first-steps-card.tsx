"use client";

import Link from "next/link";
import { useState } from "react";
import { emitAppToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useAuth } from "@/modules/auth/auth-provider";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { markOnboardingCompleted } from "@/modules/learning/learning-service";

interface FirstStepsCardProps {
  completedLessonsCount?: number;
  projectsCount?: number;
  nextLessonHref?: string;
}

export function FirstStepsCard({
  completedLessonsCount = 0,
  projectsCount = 0,
  nextLessonHref,
}: FirstStepsCardProps) {
  const { user, profile, refreshProfile } = useAuth();
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!user || !profile || profile.onboarding_completed_at || dismissed) {
    return null;
  }

  const hasCustomProfile = Boolean(
    profile.username && (profile.bio || profile.headline || profile.skills.length > 0),
  );
  const hasCompletedLesson =
    completedLessonsCount > 0 || (profile.xp_total ?? 0) > 0;
  const hasProject = projectsCount > 0;

  const steps = [
    {
      id: "profile",
      number: "01",
      title: t("onboarding.profile.title"),
      description: t("onboarding.profile.detail"),
      done: hasCustomProfile,
      href: "/conta",
      cta: t("onboarding.profile.cta"),
    },
    {
      id: "lesson",
      number: "02",
      title: t("onboarding.lesson.title"),
      description: t("onboarding.lesson.detail"),
      done: hasCompletedLesson,
      href: nextLessonHref ?? "/trilhas",
      cta: nextLessonHref ? t("onboarding.lesson.ctaStart") : t("onboarding.lesson.ctaTracks"),
    },
    {
      id: "project",
      number: "03",
      title: t("onboarding.project.title"),
      description: t("onboarding.project.detail"),
      done: hasProject,
      href: "/projetos",
      cta: t("onboarding.project.cta"),
    },
  ];

  const doneCount = steps.filter((step) => step.done).length;
  const percent = Math.round((doneCount / steps.length) * 100);

  async function handleCompleteOnboarding() {
    if (!user) return;
    const client = getSupabaseClient();
    if (!client) {
      setDismissed(true);
      return;
    }

    setSaving(true);
    try {
      await markOnboardingCompleted(user.id, client);
      await refreshProfile();
      setDismissed(true);
      emitAppToast({
        tone: "success",
        title: t("onboarding.doneToast"),
        detail: t("onboarding.doneToastDetail"),
      });
    } catch {
      setDismissed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby="onboarding-steps-title"
      className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
    >
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2
              id="onboarding-steps-title"
              className="font-display text-base font-semibold tracking-[-0.015em] text-[var(--text-primary)]"
            >
              {t("onboarding.title")}
            </h2>
            <p className="font-mono text-xs text-[var(--text-secondary)]">
              {t("onboarding.progress", { done: doneCount, total: steps.length, percent })}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCompleteOnboarding()}
            disabled={saving}
            className="inline-flex min-h-8 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
          >
            {doneCount === steps.length ? t("onboarding.finish") : t("onboarding.hide")}
          </button>
        </div>

        <div
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("firstSteps.firstStepsProgress")}
          className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]"
        >
          <div
            className="h-full rounded-full bg-[var(--accent-primary)] transition-all duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      <ol className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
        {steps.map((step) => (
          <li
            key={step.id}
            className="flex flex-col justify-between gap-3 p-4 transition-colors hover:bg-[var(--bg-elevated)]/30"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 font-mono text-xs">
                <span className="font-medium text-[var(--accent-primary)]">
                  {t("firstSteps.step")} {step.number}
                </span>
                {step.done ? (
                  <span className="rounded-md border border-[var(--status-success)]/35 bg-[var(--status-success)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--status-success)]">
                    {t("firstSteps.done")}
                  </span>
                ) : (
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {t("firstSteps.toDo")}
                  </span>
                )}
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {step.title}
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {step.description}
              </p>
            </div>

            <Link
              href={step.href}
              className="inline-flex min-h-8 w-fit items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)]"
            >
              {step.cta}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

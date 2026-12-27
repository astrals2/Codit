"use client";

import { ClassroomDemoBoard } from "@/components/classroom/classroom-demo-board";
import { ButtonLink } from "@/components/ui/button";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";

const STEPS: readonly { title: TranslationKey; detail: TranslationKey }[] = [
  { title: "classroom.visitor.step1Title", detail: "classroom.visitor.step1Detail" },
  { title: "classroom.visitor.step2Title", detail: "classroom.visitor.step2Detail" },
  { title: "classroom.visitor.step3Title", detail: "classroom.visitor.step3Detail" },
];

const SIGN_UP_HREF = "/auth?mode=signup&next=/turmas";
const SIGN_IN_HREF = "/auth?next=/turmas";

/** `/turmas` sem conta: mostra o painel do professor antes de pedir login. */
export function ClassroomsVisitorPage() {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        <header className="space-y-2">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-balance text-[var(--text-primary)] sm:text-3xl">
            {t("classroom.visitor.title")}
          </h1>
          <p className="max-w-[62ch] text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            {t("classroom.visitor.lead")}
          </p>
        </header>
        <ClassroomDemoBoard />
      </div>

      <section aria-labelledby="classroom-steps-title" className="space-y-4">
        <h2
          id="classroom-steps-title"
          className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
        >
          {t("classroom.visitor.stepsTitle")}
        </h2>
        <ol className="grid gap-x-8 gap-y-5 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="border-t border-[var(--border-strong)] pt-3">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                <span className="codit-num mr-2 text-[var(--accent-primary)]">{index + 1}</span>
                {t(step.title)}
              </h3>
              <p className="mt-1 max-w-[46ch] text-sm leading-relaxed text-[var(--text-secondary)]">
                {t(step.detail)}
              </p>
            </li>
          ))}
        </ol>
        <p className="max-w-[70ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("classroom.visitor.privacy")}
        </p>
      </section>

      <section
        aria-labelledby="classroom-sign-in-title"
        className="flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-6 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <h2
            id="classroom-sign-in-title"
            className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
          >
            {t("classroom.signInTitle")}
          </h2>
          <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {t("classroom.visitor.signInDetail")}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <ButtonLink href={SIGN_UP_HREF} size="lg">
            {t("classroom.visitor.create")}
          </ButtonLink>
          <ButtonLink href={SIGN_IN_HREF} variant="secondary" size="lg">
            {t("classroom.signIn")}
          </ButtonLink>
        </div>
      </section>
    </main>
  );
}

"use client";

import type { ReactNode } from "react";
import { LIVE_STATE_TONE } from "@/components/classroom/live-state-tone";
import { HeroChallenge } from "@/components/home/hero-workbench";
import { TintedCode } from "@/components/home/tinted-code";
import { ButtonLink } from "@/components/ui/button";
import { DEMO_CLASSROOM, DEMO_CLASSROOM_CASES } from "@/modules/demo/demo-classroom";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { TUTORIAL_FIRST_LESSON_HREF } from "@/modules/learning/track-unlock";

function Flow({
  id,
  title,
  body,
  note,
  link,
  visual,
}: {
  id: string;
  title: TranslationKey;
  body: TranslationKey;
  note: TranslationKey;
  link: { label: TranslationKey; href: string };
  visual: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-labelledby={id}
      className="grid items-start gap-x-12 gap-y-6 border-t border-[var(--border-strong)] pt-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
    >
      <div className="space-y-4">
        <h2
          id={id}
          className="font-display max-w-[22ch] text-2xl font-semibold tracking-[-0.025em] text-balance text-[var(--text-primary)] md:text-3xl"
        >
          {t(title)}
        </h2>
        <p className="max-w-[56ch] text-base leading-relaxed text-[var(--text-secondary)]">
          {t(body)}
        </p>
        <p className="max-w-[56ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          {t(note)}
        </p>
        <ButtonLink href={link.href} variant="secondary" size="lg">
          {t(link.label)}
        </ButtonLink>
      </div>
      {visual}
    </section>
  );
}

function CursorFlag({ name, tone }: { name: string; tone: string }) {
  return (
    <span className={`ml-0.5 border-l-2 pl-0 ${tone}`}>
      <span className="ml-1 rounded-sm border border-current px-1 font-sans text-xs">{name}</span>
    </span>
  );
}

/** Desenho parado de duas pessoas no mesmo arquivo; o texto da legenda diz isso. */
function PairIllustration() {
  const { t } = useI18n();
  const lines = t("home.create.code").split("\n");
  return (
    <figure className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <pre className="overflow-x-auto codit-code-surface bg-[var(--bg-code)] p-4 font-mono text-[13px] leading-[1.9] text-[var(--text-primary)] sm:p-5">
        {lines.map((line, index) => (
          <span key={index} className="block min-h-[1.9em]">
            <TintedCode code={line} path="placar.js" />
            {index === 3 ? <CursorFlag name="Ana" tone="text-[var(--status-voice)]" /> : null}
            {index === 6 ? (
              <CursorFlag name={t("home.create.you")} tone="text-[var(--accent-primary)]" />
            ) : null}
          </span>
        ))}
      </pre>
      <figcaption className="border-t border-[var(--border-subtle)] px-4 py-3 text-sm text-[var(--text-secondary)] sm:px-5">
        {t("home.create.caption")}
      </figcaption>
    </figure>
  );
}

function ClassIllustration() {
  const { t, locale } = useI18n();
  const classroom = DEMO_CLASSROOM[locale];
  return (
    <figure className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <p className="px-4 pt-4 text-sm font-semibold text-[var(--text-primary)] sm:px-5">
        {classroom.lesson}
      </p>
      <ul className="divide-y divide-[var(--border-subtle)] px-4 py-1 sm:px-5">
        {classroom.students.map((student) => (
          <li key={student.username} className="flex min-h-12 items-center justify-between gap-3">
            <span className="text-sm text-[var(--text-primary)]">{student.name}</span>
            <span className="flex items-center gap-3">
              <span className="codit-num text-sm text-[var(--text-secondary)]">
                {t("classroom.live.tests", {
                  passed: student.passed,
                  total: DEMO_CLASSROOM_CASES.length,
                })}
              </span>
              <span
                className={`w-28 rounded-md border px-2 py-0.5 text-center text-xs font-medium ${LIVE_STATE_TONE[student.state]}`}
              >
                {t(`classroom.live.state.${student.state}` as TranslationKey)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="border-t border-[var(--border-subtle)] px-4 py-3 text-sm text-[var(--text-secondary)] sm:px-5">
        {t("home.teach.caption")}
      </figcaption>
    </figure>
  );
}

/** Aprender, criar e ensinar: cada caminho com um pedaço do produto ao lado. */
export function HomeFlows() {
  return (
    <div className="space-y-16">
      <Flow
        id="home-learn"
        title="home.learn.title"
        body="home.learn.body"
        note="home.learn.note"
        link={{ label: "home.learn.link", href: TUTORIAL_FIRST_LESSON_HREF }}
        visual={<HeroChallenge />}
      />
      <Flow
        id="home-create"
        title="home.create.title"
        body="home.create.body"
        note="home.create.note"
        link={{ label: "home.create.link", href: "/demo" }}
        visual={<PairIllustration />}
      />
      <Flow
        id="home-teach"
        title="home.teach.title"
        body="home.teach.body"
        note="home.teach.note"
        link={{ label: "home.teach.link", href: "/turmas" }}
        visual={<ClassIllustration />}
      />
    </div>
  );
}

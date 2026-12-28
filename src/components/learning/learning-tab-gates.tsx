"use client";

import { SignInGate } from "@/components/ui/sign-in-gate";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { TUTORIAL_FIRST_LESSON_HREF } from "@/modules/learning/track-unlock";

interface PreviewRow {
  title: TranslationKey;
  detail: TranslationKey;
  /** Chave traduzida ou um valor igual nos dois idiomas. */
  meta: TranslationKey | { text: string };
}

function PreviewRows({ rows }: { rows: readonly PreviewRow[] }) {
  const { t } = useI18n();
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li
          key={row.title}
          className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5"
        >
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-[var(--text-primary)]">
              {t(row.title)}
            </span>
            <span className="block truncate text-xs text-[var(--text-secondary)]">
              {t(row.detail)}
            </span>
          </span>
          <span className="shrink-0 text-xs font-medium text-[var(--accent-primary)]">
            {typeof row.meta === "string" ? t(row.meta) : row.meta.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Exemplos ilustrativos (não são dados de ninguém): mostram ao visitante o que
// cada aba guarda depois do login, em vez de uma tela vazia (UX-10).
const PRACTICE_PREVIEW: readonly PreviewRow[] = [
  { title: "gate.preview.dailyTitle", detail: "gate.preview.dailyDetail", meta: { text: "+30 XP" } },
  { title: "gate.preview.loopsTitle", detail: "gate.preview.loopsDetail", meta: "gate.preview.today" },
  { title: "gate.preview.listsTitle", detail: "gate.preview.listsDetail", meta: "gate.preview.tomorrow" },
];

const COMPETE_PREVIEW: readonly PreviewRow[] = [
  { title: "gate.preview.duelTitle", detail: "gate.preview.duelDetail", meta: "gate.preview.open" },
  { title: "gate.preview.rankTitle", detail: "gate.preview.rankDetail", meta: "gate.preview.rankMeta" },
];

const PROGRESS_PREVIEW: readonly PreviewRow[] = [
  { title: "gate.preview.trackTitle", detail: "gate.preview.trackDetail", meta: { text: "58%" } },
  { title: "gate.preview.streakTitle", detail: "gate.preview.streakDetail", meta: "gate.preview.streakMeta" },
  { title: "gate.preview.conceptsTitle", detail: "gate.preview.conceptsDetail", meta: { text: "3" } },
];

export function PracticeSignInGate() {
  const { t } = useI18n();
  return (
    <SignInGate
      title={t("gate.practice.title")}
      description={t("gate.practice.detail")}
      preview={<PreviewRows rows={PRACTICE_PREVIEW} />}
      secondary={{ label: t("gate.practice.secondary"), href: TUTORIAL_FIRST_LESSON_HREF }}
    />
  );
}

export function CompeteSignInGate() {
  const { t } = useI18n();
  return (
    <SignInGate
      title={t("gate.compete.title")}
      description={t("gate.compete.detail")}
      preview={<PreviewRows rows={COMPETE_PREVIEW} />}
    />
  );
}

export function ProgressSignInGate() {
  const { t } = useI18n();
  return (
    <SignInGate
      title={t("gate.progress.title")}
      description={t("gate.progress.detail")}
      preview={<PreviewRows rows={PROGRESS_PREVIEW} />}
    />
  );
}

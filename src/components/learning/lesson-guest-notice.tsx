"use client";

import { ButtonLink } from "@/components/ui/button";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Visitante passou nos testes: o resultado ainda não está guardado em lugar nenhum. */
export function LessonGuestNotice({
  signupHref,
  nextLessonSlug,
}: {
  signupHref: string;
  nextLessonSlug: string | null;
}) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-success)]/40 bg-[var(--status-success)]/10 p-4"
    >
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          {t("learning.guest.passedTitle")}
        </p>
        <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("learning.guest.passedDetail")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={signupHref}>{t("learning.guest.keep")}</ButtonLink>
        {nextLessonSlug ? (
          <ButtonLink
            variant="secondary"
            href={`/trilhas/licao?slug=${encodeURIComponent(nextLessonSlug)}`}
          >
            {t("lesson.next")}
          </ButtonLink>
        ) : null}
      </div>
    </div>
  );
}

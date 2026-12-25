"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Os testes passaram, mas o servidor não registrou: diz o motivo e deixa tentar de novo. */
export function LessonUnsavedNotice({
  reason,
  queued,
  saving,
  nextLessonSlug,
  onRetry,
}: {
  reason: string;
  /** Guardada no aparelho para reenvio; falso quando o servidor recusou o resultado. */
  queued: boolean;
  saving: boolean;
  nextLessonSlug: string | null;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 p-4"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          {t("lesson.unsaved.title")}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          {reason}
          {queued ? ` ${t("lesson.unsaved.queued")}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {queued ? (
          <Button size="sm" onClick={onRetry} disabled={saving}>
            {t("lesson.unsaved.retry")}
          </Button>
        ) : null}
        {nextLessonSlug ? (
          <ButtonLink
            size="sm"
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

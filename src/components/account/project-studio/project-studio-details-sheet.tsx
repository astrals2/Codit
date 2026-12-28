"use client";

import type { ReactNode, RefObject } from "react";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Folha de detalhes do projeto no celular (o foco e o Esc vêm do useDialogA11y do estúdio). */
export function ProjectStudioDetailsSheet({
  dialogRef,
  titleError,
  onClose,
  children,
}: {
  dialogRef: RefObject<HTMLDivElement | null>;
  titleError: string | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("projectStudioDetailsSheet.projectDetails")}
      className="fixed inset-0 z-[65] flex items-end justify-center bg-black/60 lg:hidden"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-xl border-t border-[var(--border-strong)] bg-[var(--bg-surface)] pb-[var(--codit-safe-bottom)] shadow-xl"
      >
        <div className="flex min-h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {t("projectStudioDetailsSheet.projectDetails")}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("projectStudioDetailsSheet.closeDetails")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-sm text-[var(--text-secondary)]"
          >
            ✕
          </button>
        </div>
        {titleError ? (
          <p
            role="alert"
            className="shrink-0 border-b border-[var(--status-error)]/40 bg-[var(--status-error)]/10 px-4 py-1.5 text-xs font-medium text-[var(--text-primary)]"
          >
            {titleError}
          </p>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

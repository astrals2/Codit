"use client";

import { useState } from "react";
import type { ClassroomLiveReporter } from "@/components/classroom/use-classroom-live-reporter";
import { LIVE_HELP_MESSAGE_MAX } from "@/modules/classroom/classroom-live-service";
import { useI18n } from "@/modules/i18n/i18n-provider";

/** Aviso da aula ao vivo na lição: transparência sobre o que o professor vê e pedido de ajuda. */
export function LiveSessionBanner({ live }: { live: ClassroomLiveReporter }) {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  const { session } = live;
  if (!session) return null;

  return (
    <section
      aria-labelledby="live-session-title"
      className="space-y-3 rounded-lg border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2
            id="live-session-title"
            className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]"
          >
            <span aria-hidden="true" className="relative flex size-2">
              <span className="absolute inline-flex size-full rounded-full bg-[var(--status-error)] opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex size-2 rounded-full bg-[var(--status-error)]" />
            </span>
            {t("liveSessionBanner.liveLessonIn")} {session.classroom_name}
          </h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t("liveSessionBanner.yourTeacherSeesYourStatusAnd")}
            {live.shareCode ? t("liveSessionBanner.andAlsoTheCodeOfThis") : ""}. {t("liveSessionBanner.nothingIsSentOutsideTheLesson")}
          </p>
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
          <input
            type="checkbox"
            checked={live.shareCode}
            onChange={(event) => live.setShareCode(event.target.checked)}
            className="size-4 accent-[var(--accent-primary)]"
          />
          {t("liveSessionBanner.shareMyCode")}
        </label>
      </div>

      {live.teacherNote ? (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              {t("liveSessionBanner.noteFromYourTeacher")}
            </p>
            <p className="whitespace-pre-wrap text-sm text-[var(--text-primary)]">
              {live.teacherNote.text}
            </p>
          </div>
          <button
            type="button"
            onClick={live.dismissNote}
            className="shrink-0 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
          >
            {t("whatsNew.ok")}
          </button>
        </div>
      ) : null}

      {live.helpRequested ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {t("liveSessionBanner.helpRequestSentYourTeacherWill")}
          </p>
          <button
            type="button"
            onClick={live.cancelHelp}
            className="min-h-8 rounded-md border border-[var(--border-strong)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {t("liveSessionBanner.cancelRequest")}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={message}
            maxLength={LIVE_HELP_MESSAGE_MAX}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                live.requestHelp(message);
                setMessage("");
              }
            }}
            placeholder={t("liveSessionBanner.whereDidYouGetStuckOptional")}
            aria-label={t("liveSessionBanner.messageToYourTeacher")}
            className="min-h-9 min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              live.requestHelp(message);
              setMessage("");
            }}
            className="min-h-9 shrink-0 rounded-md bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--accent-primary-fg)] hover:bg-[var(--accent-primary-hover)]"
          >
            {t("chatPlus.help.ask")}
          </button>
        </div>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LessonMarkdownBlocks } from "@/components/learning/lesson-markdown";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { LessonHintState } from "@/modules/learning/learning-schemas";
import { getLessonHints } from "@/modules/learning/learning-service";
import { parseLessonMarkdown } from "@/modules/learning/lesson-markdown";

interface LessonHintsProps {
  lessonId: string;
  isAuthenticated: boolean;
  /** Tentativas registradas no servidor: mudou, outra dica pode ter liberado. */
  attempts: number;
  completed: boolean;
}

/** Dicas escritas da lição. Funcionam sem o assistente de IA e abrem uma por vez. */
export function LessonHints({ lessonId, isAuthenticated, attempts, completed }: LessonHintsProps) {
  const { t } = useI18n();
  const [hints, setHints] = useState<LessonHintState[]>([]);
  const [opening, setOpening] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const openedRef = useRef<HTMLLIElement | null>(null);
  const [focusLevel, setFocusLevel] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    getLessonHints(lessonId)
      .then((next) => {
        if (!cancelled) setHints(next);
      })
      // Sem rede: ficam as que já estavam na tela.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [lessonId, isAuthenticated, attempts, completed]);

  // O botão some ao abrir: o foco vai para o texto da dica.
  useEffect(() => {
    if (focusLevel !== null) openedRef.current?.focus();
  }, [focusLevel]);

  async function open(level: number) {
    setOpening(level);
    setFailed(false);
    try {
      setHints(await getLessonHints(lessonId, level));
      setFocusLevel(level);
    } catch {
      setFailed(true);
    } finally {
      setOpening(null);
    }
  }

  if (hints.length === 0) return null;

  const next = hints.find((hint) => hint.content === null);
  const needsAccount = hints.some((hint) => hint.attempts_needed === null);

  return (
    <section
      aria-labelledby="lesson-hints-title"
      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3"
    >
      <h2 id="lesson-hints-title" className="text-sm font-semibold text-[var(--text-primary)]">
        {t("lesson.hints.title")}
      </h2>
      {completed ? null : (
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{t("lesson.hints.help")}</p>
      )}
      <ol className="mt-2 divide-y divide-[var(--border-subtle)]">
        {hints.map((hint) => (
          <li
            key={hint.hint_level}
            ref={hint.hint_level === focusLevel ? openedRef : undefined}
            tabIndex={hint.hint_level === focusLevel ? -1 : undefined}
            className="py-2.5 focus:outline-none"
          >
            <p className="text-sm text-[var(--text-primary)]">
              {hint.hint_level}. {hint.title}
            </p>
            {hint.content !== null ? (
              <div className="mt-1">
                <LessonMarkdownBlocks blocks={parseLessonMarkdown(hint.content)} />
              </div>
            ) : hint.attempts_needed === null ? null : hint.attempts_needed > 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {hint.attempts_needed === 1
                  ? t("lesson.hints.waitOne")
                  : t("lesson.hints.waitMany", { count: hint.attempts_needed })}
              </p>
            ) : hint !== next ? (
              <p className="text-xs text-[var(--text-secondary)]">
                {t("lesson.hints.previousFirst")}
              </p>
            ) : (
              <>
                {hint.hint_level === 3 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t("lesson.hints.costsXp")}
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={opening !== null}
                  onClick={() => void open(hint.hint_level)}
                  className="mt-1.5 inline-flex min-h-9 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
                >
                  {opening === hint.hint_level
                    ? t("lesson.hints.opening")
                    : t("lesson.hints.open", { level: hint.hint_level })}
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
      {needsAccount ? (
        <p className="text-xs text-[var(--text-secondary)]">
          <Link href="/auth?mode=signup" className="underline hover:text-[var(--text-primary)]">
            {t("lesson.hints.needsAccount")}
          </Link>
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="mt-2 text-xs text-[var(--status-error)]">
          {t("lesson.hints.failed")}
        </p>
      ) : null}
    </section>
  );
}

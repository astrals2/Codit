"use client";

import Link from "next/link";
import {
  useMemo,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { LockIcon, TrackLockNotice } from "@/components/learning/track-lock-notice";
import { TrackPathEndCard } from "@/components/learning/track-path-end-card";
import { TrackPickerSheet } from "@/components/learning/track-picker-sheet";
import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { getLessonLanguageMeta } from "@/modules/learning/lesson-language-meta";
import type { TrackWithLessonsAndProgress } from "@/modules/learning/learning-service";
import {
  isTutorialTrack,
  listUnlockingTracks,
  previousDifficulty,
  resolveTrackUnlock,
  type TrackUnlockMap,
  pickPlacementTrack,
} from "@/modules/learning/track-unlock";

const SELECTED_TRACK_KEY = "codit:learning-path:track";

/** Deslocamento horizontal (px) de cada nó: zigue-zague suave do caminho. */
const PATH_OFFSETS = [0, 36, 56, 36, 0, -36, -56, -36] as const;

const DIFFICULTY_KEYS: Record<string, TranslationKey> = {
  beginner: "learning.levelBeginner",
  intermediate: "learning.levelIntermediate",
  advanced: "learning.levelAdvanced",
};

const STATUS_KEYS: Record<string, TranslationKey> = {
  completed: "learning.completedBadge",
  in_progress: "learning.inProgressBadge",
  not_started: "learning.availableBadge",
};

type NodeState = "completed" | "current" | "in_progress" | "not_started";

function subscribeToNothing(): () => void {
  return () => undefined;
}

/** `/trilhas?trilha=<slug>` (paleta de comandos) abre direto nessa trilha. */
function readRequestedTrackSlug(): string {
  return new URLSearchParams(window.location.search).get("trilha")?.trim() ?? "";
}

function readStoredTrackId(): string {
  try {
    return window.localStorage.getItem(SELECTED_TRACK_KEY) ?? "";
  } catch {
    return "";
  }
}

function lessonHref(slug: string): string {
  return `/trilhas/licao?slug=${encodeURIComponent(slug)}`;
}

function pickDefaultTrackId(
  tracks: readonly TrackWithLessonsAndProgress[],
  preferredTrackId: string | null,
  unlockMap: TrackUnlockMap | null,
): string | null {
  const open = (item: TrackWithLessonsAndProgress) =>
    resolveTrackUnlock(unlockMap, item.track.id).isUnlocked;
  if (preferredTrackId && tracks.some((item) => item.track.id === preferredTrackId)) {
    return preferredTrackId;
  }
  const started = tracks.find(
    (item) => open(item) && item.completedCount > 0 && item.completedCount < item.totalCount,
  );
  // Quem começa do zero cai no tutorial (primeiro da lista e o único aberto).
  const firstOpen = tracks.find(
    (item) => open(item) && !resolveTrackUnlock(unlockMap, item.track.id).isCompleted,
  );
  return (started ?? firstOpen ?? tracks[0])?.track.id ?? null;
}

function NodeIcon({
  state,
  isLast,
  position,
}: {
  state: NodeState;
  isLast: boolean;
  position: number;
}) {
  const common = {
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (state === "completed") {
    return (
      <svg {...common}>
        <path d="M20 6 9 17l-5-5" />
      </svg>
    );
  }
  if (isLast) {
    return (
      <svg {...common}>
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
        <path d="M4 22h16" />
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
      </svg>
    );
  }
  if (state === "current" || state === "in_progress") {
    return (
      <svg {...common} fill="currentColor" strokeWidth={1.5}>
        <path d="M12 2.5l2.9 5.9 6.5.95-4.7 4.6 1.1 6.45L12 17.35 6.2 20.4l1.1-6.45-4.7-4.6 6.5-.95z" />
      </svg>
    );
  }
  // Lição ainda não feita: o número mostra a ordem do caminho (UX-11).
  return (
    <span aria-hidden="true" className="codit-num text-lg font-bold">
      {position}
    </span>
  );
}

export function LearningPath({
  tracks,
  isSignedIn,
  unlockMap,
  preferredTrackId,
}: {
  tracks: readonly TrackWithLessonsAndProgress[];
  isSignedIn: boolean;
  /** Estado de desbloqueio por trilha; null = sem travas (RPC indisponível). */
  unlockMap: TrackUnlockMap | null;
  /** Trilha da última lição em andamento (cartão "continuar"). */
  preferredTrackId: string | null;
}) {
  const { t } = useI18n();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // A escolha do aluno fica salva no aparelho; sem escolha, abre onde ele parou.
  const storedId = useSyncExternalStore(subscribeToNothing, readStoredTrackId, () => "");
  const requestedSlug = useSyncExternalStore(
    subscribeToNothing,
    readRequestedTrackSlug,
    () => "",
  );
  const requestedId =
    tracks.find((item) => item.track.slug === requestedSlug)?.track.id ?? "";
  const selectedId =
    chosenId ??
    pickDefaultTrackId(tracks, requestedId || storedId || preferredTrackId, unlockMap);

  function selectTrack(trackId: string) {
    setChosenId(trackId);
    try {
      window.localStorage.setItem(SELECTED_TRACK_KEY, trackId);
    } catch {
      // Sem armazenamento: a escolha vale só nesta visita.
    }
  }

  const selected =
    tracks.find((item) => item.track.id === selectedId) ?? tracks[0] ?? null;

  const currentIndex = useMemo(() => {
    if (!selected) return -1;
    const inProgress = selected.lessons.findIndex(
      (entry) => entry.status === "in_progress",
    );
    if (inProgress >= 0) return inProgress;
    return selected.lessons.findIndex((entry) => entry.status !== "completed");
  }, [selected]);

  if (!selected) return null;

  const nextLesson = selected.lessons[currentIndex] ?? selected.lessons[0];
  const unlock = resolveTrackUnlock(unlockMap, selected.track.id);
  const isLocked = !unlock.isUnlocked;
  const lessonsDone =
    selected.totalCount > 0 && selected.completedCount === selected.totalCount;
  const hasExam = unlock.examQuestionCount > 0;
  // Com mini prova, a trilha só termina quando ela é aprovada.
  const isTrackDone = lessonsDone && (!hasExam || unlock.examPassed);
  const unlockingTracks = isLocked
    ? unlock.lockReason === "tutorial"
      ? tracks.filter((item) => isTutorialTrack(item.track))
      : listUnlockingTracks(
          selected.track,
          tracks.map((item) => item.track),
        ).map((track) => tracks.find((item) => item.track.id === track.id)!)
    : [];
  const placementTrack = isLocked
    ? pickPlacementTrack(
        selected.track,
        tracks.map((item) => item.track),
        unlockMap,
      )
    : null;
  const previousLevel =
    unlockingTracks[0]?.track.difficulty ?? previousDifficulty(selected.track.difficulty);
  const previousLevelKey = previousLevel ? DIFFICULTY_KEYS[previousLevel] : undefined;
  const lockHint = !isSignedIn
    ? t("learning.guest.lockHint")
    : unlock.lockReason === "tutorial"
      ? t("learning.lock.tutorialHint")
      : t("learning.lock.previousHint", {
          level: previousLevelKey ? t(previousLevelKey).toLocaleLowerCase() : "",
          language: getLessonLanguageMeta(selected.track.language).label,
        });
  const ctaLabel = lessonsDone
    ? t("learning.reviewTrack")
    : selected.completedCount > 0
      ? t("learning.continueTrack")
      : t("learning.startTrack");
  const difficultyKey = DIFFICULTY_KEYS[selected.track.difficulty];

  return (
    <div className="space-y-6">
      <div className="mx-auto w-full max-w-xl">
        {/* Faixa da trilha atual: tocar no título abre a troca de trilha */}
        <section
          aria-labelledby="codit-path-track-title"
          className="flex items-stretch overflow-hidden rounded-2xl border-b-4 border-[var(--accent-primary-hover)] bg-[var(--accent-primary)] text-[var(--accent-primary-fg)]"
        >
          <div className="relative min-w-0 flex-1 space-y-2.5 px-5 py-4 transition-colors has-[button:hover]:bg-[var(--accent-primary-hover)]">
            <div className="space-y-0.5">
              <h2
                id="codit-path-track-title"
                className="font-display text-xl font-bold leading-tight tracking-[-0.02em] [text-wrap:balance]"
              >
                {tracks.length > 1 ? (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={t("learning.path.changeTrack", { title: selected.track.title })}
                    onClick={() => setPickerOpen(true)}
                    className="inline text-left after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-l-2xl focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-4 focus-visible:after:outline-[var(--accent-primary-fg)]"
                  >
                    {selected.track.title}
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="ml-1.5 inline-block align-[-0.1em]"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                ) : (
                  selected.track.title
                )}
              </h2>
              <p className="text-xs font-medium opacity-90">
                {difficultyKey ? `${t(difficultyKey)} · ` : ""}
                {t("learning.trackMeta", {
                  lessons: selected.totalCount,
                  minutes: selected.track.estimated_minutes,
                  xp: selected.totalXpAvailable,
                })}
              </p>
            </div>
            <div
              role="progressbar"
              aria-valuenow={selected.percentComplete}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("learning.path.progressLabel", { title: selected.track.title })}
              className="h-2.5 w-full overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--accent-primary-fg)_18%,transparent)]"
            >
              <div
                className="h-full rounded-full bg-[var(--accent-primary-fg)] transition-[width] duration-500 ease-out"
                style={{ width: `${selected.percentComplete}%` }}
              />
            </div>
          </div>
          {isLocked ? (
            <div className="flex w-24 shrink-0 flex-col items-center justify-center gap-1 border-l-2 border-[color-mix(in_srgb,var(--accent-primary-fg)_16%,transparent)] px-2 text-center text-xs font-bold opacity-90 sm:w-28">
              <LockIcon size={22} />
              {t("learning.lock.cta")}
            </div>
          ) : nextLesson ? (
            <Link
              href={lessonHref(nextLesson.lesson.slug)}
              className="relative z-[1] flex w-24 shrink-0 flex-col items-center justify-center gap-1 border-l-2 border-[color-mix(in_srgb,var(--accent-primary-fg)_16%,transparent)] px-2 text-center text-xs font-bold transition-colors hover:bg-[var(--accent-primary-hover)] sm:w-28"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
              </svg>
              {ctaLabel}
            </Link>
          ) : null}
        </section>

        {selected.track.description ? (
          <p className="mt-3 px-1 text-sm leading-relaxed text-[var(--text-secondary)]">
            {selected.track.description}
          </p>
        ) : null}

        {isLocked ? (
          <TrackLockNotice lockHint={lockHint} unlockingTracks={unlockingTracks} selectTrack={selectTrack} isSignedIn={isSignedIn} placementTrack={placementTrack} />
        ) : null}

        {/* Caminho de lições em zigue-zague */}
        <ol className="codit-path relative mt-8 pb-2" aria-label={t("learning.path.lessonsLabel")}>
          {selected.lessons.map((entry, index) => {
            const isLast = index === selected.lessons.length - 1;
            const state: NodeState =
              entry.status === "completed"
                ? "completed"
                : index === currentIndex
                  ? "current"
                  : entry.status === "in_progress"
                    ? "in_progress"
                    : "not_started";
            // Zigue-zague só a partir de `sm` (globals.css); no celular a lista fica alinhada.
            const offset = PATH_OFFSETS[index % PATH_OFFSETS.length] ?? 0;
            const labelSide = offset > 0 ? "left" : "right";
            const statusLabel =
              state === "current"
                ? t("learning.nextLesson")
                : t(STATUS_KEYS[entry.status] ?? "learning.availableBadge");
            // Só feita, atual e em andamento ganham texto; o resto mostra só o XP.
            const visibleStatus = state === "not_started" || isLocked ? null : statusLabel;

            return (
              <li
                key={entry.lesson.id}
                className="codit-path-row"
                style={{ "--i": index, "--offset": `${offset}px` } as CSSProperties}
              >
                <div className="codit-path-slot">
                  {isLocked ? (
                    <span
                      role="img"
                      aria-label={t("learning.lock.nodeLabel", { n: index + 1, title: entry.lesson.title })}
                      className="codit-path-node codit-locked-node"
                    >
                      <LockIcon />
                    </span>
                  ) : (
                    <Link
                      href={lessonHref(entry.lesson.slug)}
                      data-state={state}
                      aria-label={`${index + 1}. ${entry.lesson.title} · ${statusLabel}`}
                      aria-current={state === "current" ? "step" : undefined}
                      className="codit-path-node"
                    >
                      <NodeIcon state={state} isLast={isLast} position={index + 1} />
                    </Link>
                  )}
                </div>
                <div className="codit-path-label space-y-0.5" data-side={labelSide}>
                  <p
                    className={`line-clamp-2 text-sm font-semibold leading-snug ${
                      state === "not_started"
                        ? "text-[var(--text-secondary)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    {entry.lesson.title}
                  </p>
                  <p
                    className={`codit-num text-xs ${
                      state === "current"
                        ? "font-semibold text-[var(--accent-primary)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    +{entry.lesson.xp_reward} XP{visibleStatus ? ` · ${visibleStatus}` : ""}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>

        <TrackPathEndCard
          track={selected.track}
          totalCount={selected.totalCount}
          unlock={unlock}
          lessonsDone={lessonsDone}
          isTrackDone={isTrackDone}
          isLocked={isLocked}
          isSignedIn={isSignedIn}
        />
      </div>

      {pickerOpen ? (
        <TrackPickerSheet
          tracks={tracks}
          unlockMap={unlockMap}
          selectedId={selected.track.id}
          difficultyKeys={DIFFICULTY_KEYS}
          onSelect={(trackId) => {
            selectTrack(trackId);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}
    </div>
  );
}

// Trilhas liberadas por etapa: tutorial, depois iniciante, intermediário e
// avançado, sempre dentro da mesma linguagem. A regra vale no servidor
// (`_track_unlock_states` + trigger em exercise_submissions); aqui o cliente só
// lê o resultado para mostrar cadeados e explicar o que falta.
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import type {
  TrackDifficulty,
  TrackLockReason,
  TrackRow,
  TrackUnlockStateRow,
} from "@/lib/supabase/database.types";

export const TUTORIAL_CATEGORY = "tutorial";

/** Primeira lição da trilha tutorial: ponto de partida de quem acabou de entrar. */
export const TUTORIAL_FIRST_LESSON_HREF = "/trilhas/licao?slug=pp-o-que-e-programar";

/** Login/cadastro que devolve o aluno para `next` (só caminhos internos). */
export function learningAuthHref(next: string = TUTORIAL_FIRST_LESSON_HREF): string {
  return `/auth?mode=signup&next=${encodeURIComponent(next)}`;
}

export interface TrackUnlockInfo {
  isUnlocked: boolean;
  lockReason: TrackLockReason | null;
  examQuestionCount: number;
  examPassed: boolean;
  examBestScore: number | null;
  /** Todas as lições + mini prova (quando houver). */
  isCompleted: boolean;
}

export type TrackUnlockMap = ReadonlyMap<string, TrackUnlockInfo>;

export const OPEN_TRACK: TrackUnlockInfo = {
  isUnlocked: true,
  lockReason: null,
  examQuestionCount: 0,
  examPassed: false,
  examBestScore: null,
  isCompleted: false,
};

type TrackLike = Pick<TrackRow, "id" | "category" | "difficulty" | "language"> & {
  classroom_id?: string | null;
};

export function isTutorialTrack(track: Pick<TrackRow, "category">): boolean {
  return track.category === TUTORIAL_CATEGORY;
}

export function previousDifficulty(difficulty: TrackDifficulty): TrackDifficulty | null {
  if (difficulty === "advanced") return "intermediate";
  if (difficulty === "intermediate") return "beginner";
  return null;
}

function tracksAt<T extends TrackLike>(tracks: readonly T[], language: string, difficulty: TrackDifficulty): T[] {
  return tracks.filter(
    (item) =>
      item.language === language &&
      item.difficulty === difficulty &&
      !isTutorialTrack(item) &&
      !item.classroom_id,
  );
}

/**
 * Trilhas que liberam `track` ao serem concluídas: mesma linguagem, nível
 * anterior. Sem trilha nesse nível, a avançada cai para a iniciante; sem
 * nenhuma, a lista fica vazia (vale o tutorial). Mesma regra do servidor.
 */
export function listUnlockingTracks<T extends TrackLike>(track: TrackLike, tracks: readonly T[]): T[] {
  const previous = previousDifficulty(track.difficulty);
  if (!previous) return [];
  const direct = tracksAt(tracks, track.language, previous);
  if (direct.length > 0 || track.difficulty !== "advanced") return direct;
  return tracksAt(tracks, track.language, "beginner");
}

/**
 * Trilha cujo nivelamento abre `track`: a do nível anterior quando já dá para
 * fazê-lo; senão, um nível abaixo. O servidor aceita trilha pública com prova
 * que seja iniciante ou já esteja liberada.
 */
export function pickPlacementTrack<T extends TrackLike>(
  track: TrackLike,
  tracks: readonly T[],
  map: TrackUnlockMap | null,
): T | null {
  const unlock = resolveTrackUnlock(map, track.id);
  if (!map || unlock.isUnlocked) return null;
  const candidates =
    unlock.lockReason === "tutorial"
      ? tracks.filter((item) => isTutorialTrack(item))
      : listUnlockingTracks(track, tracks);
  const withExam = candidates.filter((item) => resolveTrackUnlock(map, item.id).examQuestionCount > 0);
  const ready = withExam.find(
    (item) => item.difficulty === "beginner" || resolveTrackUnlock(map, item.id).isUnlocked,
  );
  if (ready) return ready;
  for (const item of withExam) {
    const below = pickPlacementTrack(item, tracks, map);
    if (below) return below;
  }
  return null;
}

export function toTrackUnlockMap(rows: readonly TrackUnlockStateRow[]): TrackUnlockMap {
  const map = new Map<string, TrackUnlockInfo>();
  for (const row of rows) {
    map.set(row.track_id, {
      isUnlocked: row.is_unlocked,
      lockReason: row.is_unlocked ? null : (row.lock_reason ?? "previous_level"),
      examQuestionCount: row.exam_question_count ?? 0,
      examPassed: Boolean(row.exam_passed),
      examBestScore: row.exam_best_score ?? null,
      isCompleted: Boolean(row.is_completed),
    });
  }
  return map;
}

/**
 * Visitante sem conta: nada fica salvo, então vale o estado de quem começa do
 * zero (só o tutorial aberto). Mesma regra do servidor para "nível sem trilha".
 */
export function buildGuestUnlockMap(tracks: readonly TrackLike[]): TrackUnlockMap {
  const map = new Map<string, TrackUnlockInfo>();
  const hasTutorial = tracks.some(isTutorialTrack);
  for (const track of tracks) {
    let reason: TrackLockReason | null = null;
    if (isTutorialTrack(track) || track.classroom_id) {
      reason = null;
    } else if (track.difficulty === "beginner") {
      reason = hasTutorial ? "tutorial" : null;
    } else if (listUnlockingTracks(track, tracks).length > 0) {
      reason = "previous_level";
    } else {
      reason = hasTutorial ? "tutorial" : null;
    }
    map.set(track.id, { ...OPEN_TRACK, isUnlocked: reason === null, lockReason: reason });
  }
  return map;
}

/** Estado de uma trilha; sem mapa (migração ausente) tudo fica aberto. */
export function resolveTrackUnlock(map: TrackUnlockMap | null, trackId: string): TrackUnlockInfo {
  return map?.get(trackId) ?? OPEN_TRACK;
}

/** Tutorial sempre primeiro; o resto mantém a ordem recebida. */
export function sortTutorialFirst<T extends { track: Pick<TrackRow, "category"> }>(items: readonly T[]): T[] {
  return [...items.filter((item) => isTutorialTrack(item.track)), ...items.filter((item) => !isTutorialTrack(item.track))];
}

/**
 * Lê o estado do servidor. Devolve null quando a RPC não existe ou falha: a
 * interface fica sem cadeados e o servidor continua barrando o que não pode.
 */
export async function fetchTrackUnlockMap(client: CoditSupabaseClient): Promise<TrackUnlockMap | null> {
  try {
    const { data, error } = await client.rpc("get_track_unlock_states");
    if (error || !Array.isArray(data)) return null;
    return toTrackUnlockMap(data as TrackUnlockStateRow[]);
  } catch {
    return null;
  }
}

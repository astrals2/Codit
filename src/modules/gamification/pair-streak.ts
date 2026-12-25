/**
 * Regra da sequência em dupla, espelho puro de `public._advance_streak_pairs`
 * (migração `20261226000001`). Datas são dias de estudo no formato `YYYY-MM-DD`,
 * os mesmos de `profiles.last_activity_date`.
 */
export interface PairStreakState {
  currentStreak: number;
  bestStreak: number;
  lastBothDate: string | null;
}

export interface PairStreakAdvance {
  state: PairStreakState;
  /** Só um dos dois estudou: o parceiro recebe "fulano estudou hoje, falta você". */
  notifyPartner: boolean;
}

/** Dia anterior em UTC (`YYYY-MM-DD`). */
export function previousUtcDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** Aplica o estudo de um dos dois em `day`; `partnerDay` é o último dia do parceiro. */
export function advancePairStreak(
  state: PairStreakState,
  day: string,
  partnerDay: string | null,
): PairStreakAdvance {
  const yesterday = previousUtcDay(day);

  if (partnerDay === day) {
    if (state.lastBothDate !== null && state.lastBothDate >= day) {
      return { state, notifyPartner: false };
    }
    const next = state.lastBothDate === yesterday ? state.currentStreak + 1 : 1;
    return {
      state: {
        currentStreak: next,
        bestStreak: Math.max(state.bestStreak, next),
        lastBothDate: day,
      },
      notifyPartner: false,
    };
  }

  const broken =
    state.currentStreak > 0 &&
    (state.lastBothDate === null || state.lastBothDate < yesterday);
  return {
    state: broken ? { ...state, currentStreak: 0 } : state,
    notifyPartner: true,
  };
}

/** Sequência mostrada hoje: zero quando passou um dia inteiro sem os dois. */
export function effectivePairStreak(
  state: PairStreakState,
  today: string,
): number {
  if (state.lastBothDate === null) return 0;
  return state.lastBothDate >= previousUtcDay(today) ? state.currentStreak : 0;
}

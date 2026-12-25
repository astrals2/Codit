// O Realtime encerra o canal de quem envia mais de 5 atualizações de presence
// em 30 s (ClientPresenceRateLimitReached). Alternar microfone e fone várias
// vezes derrubava a chamada. O presence fica limitado; o estado imediato vai por
// broadcast.

import { pickCurrentSession } from "@/modules/messaging/voice-call/voice-call-signaling";
import type { CallParticipantPresence } from "@/modules/messaging/voice-call/voice-call-types";

export const PRESENCE_WINDOW_MS = 30_000;
export const PRESENCE_MAX_TRACKS = 3;

export interface CallPresenceTracker {
  /** Pede uma atualização: sai na hora ou assim que a janela permitir. */
  request: () => void;
  /** Canal (re)assinado: o limite do servidor recomeça. */
  reset: () => void;
}

export function createCallPresenceTracker(
  track: () => void,
  now: () => number = Date.now,
): CallPresenceTracker {
  let sentAt: number[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const reset = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    sentAt = [];
  };

  const request = () => {
    // Já há um envio agendado, e ele lê o estado atual quando rodar.
    if (timer !== null) {
      return;
    }
    const current = now();
    sentAt = sentAt.filter((at) => current - at < PRESENCE_WINDOW_MS);
    if (sentAt.length < PRESENCE_MAX_TRACKS) {
      sentAt.push(current);
      track();
      return;
    }
    timer = setTimeout(
      () => {
        timer = null;
        request();
      },
      (sentAt[0] ?? current) + PRESENCE_WINDOW_MS - current,
    );
  };

  return { request, reset };
}

/**
 * Sobrepõe ao presence (que pode estar atrasado pelo limite acima) o estado mais
 * novo recebido por broadcast da mesma sessão.
 */
export function applyCallStateOverrides(
  rawState: Record<string, CallParticipantPresence[]>,
  overrides: ReadonlyMap<string, CallParticipantPresence>,
  endedSessionIds?: ReadonlySet<string>,
): Record<string, CallParticipantPresence[]> {
  return Object.fromEntries(
    Object.entries(rawState).map(([userId, entries]) => {
      const latest = pickCurrentSession(entries, endedSessionIds);
      if (!latest) {
        return [userId, []];
      }
      const override = overrides.get(userId);
      const isNewer =
        override &&
        override.sessionId === latest.sessionId &&
        (override.stateSeq ?? 0) > (latest.stateSeq ?? 0);
      return [userId, [isNewer ? override : latest]];
    }),
  );
}

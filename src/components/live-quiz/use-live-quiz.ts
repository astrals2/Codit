"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type { LiveQuizStatus } from "@/lib/supabase/database.types";
import {
  LIVE_QUIZ_STATE_EVENT,
  buildLiveQuizStateEvent,
  liveQuizChannelEventSchema,
  liveQuizTopic,
  type LiveQuizState,
} from "@/modules/live-quiz/live-quiz-schemas";
import { getLiveQuizState } from "@/modules/live-quiz/live-quiz-service";

/**
 * Estado do quiz para apresentador e jogador. O canal `codit:quiz:<id>` só avisa
 * que algo mudou; o estado vem sempre de `get_live_quiz_state` (autoritativo).
 * Polling curto cobre avisos perdidos e o contador de respostas do apresentador.
 */
export function useLiveQuiz(quizId: string | null, userId: string | null) {
  const [state, setState] = useState<LiveQuizState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (!quizId || !userId || inFlight.current) return;
    const client = getSupabaseClient();
    if (!client) return;
    inFlight.current = true;
    try {
      const next = await getLiveQuizState(quizId, client);
      setState(next);
      setReceivedAt(Date.now());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Erro");
    } finally {
      inFlight.current = false;
    }
  }, [quizId, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    if (!quizId || !userId) return;
    const client = getSupabaseClient();
    if (!client) return;
    const buildChannel = () =>
      client
        .channel(liveQuizTopic(quizId), { config: { private: true } })
        .on("broadcast", { event: LIVE_QUIZ_STATE_EVENT }, (message) => {
          if (liveQuizChannelEventSchema.safeParse(message.payload).success) {
            void refresh();
          }
        });
    const closeChannel = openResilientChannel(
      client,
      () => (channelRef.current = buildChannel()),
      { onResume: () => void refresh() },
    );
    return () => {
      channelRef.current = null;
      closeChannel();
    };
  }, [quizId, userId, refresh]);

  const status = state?.status ?? null;
  const isHost = state?.is_host ?? false;
  useEffect(() => {
    if (!status || status === "finished") return;
    // Apresentador acompanha respostas e entradas de perto; jogador só como reserva do canal.
    const interval = isHost ? (status === "reveal" ? 4000 : 1500) : 4000;
    const timer = window.setInterval(() => void refresh(), interval);
    return () => window.clearInterval(timer);
  }, [status, isHost, refresh]);

  const broadcast = useCallback((nextStatus: LiveQuizStatus, currentIndex: number) => {
    void channelRef.current?.send({
      type: "broadcast",
      event: LIVE_QUIZ_STATE_EVENT,
      payload: buildLiveQuizStateEvent(nextStatus, currentIndex),
    });
  }, []);

  return { state, receivedAt, error, refresh, broadcast };
}

/** Relógio local para a contagem regressiva (para quando `active` é falso). */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [active, intervalMs]);
  return now;
}

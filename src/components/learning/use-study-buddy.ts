"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type { AssertRunSummary } from "@/modules/learning/assert-runner";
import {
  buildStudyChannelTopic,
  deriveStudyActivity,
  describeStudyPartner,
  INITIAL_STUDY_PARTNER_STATE,
  STUDY_BROADCAST_THROTTLE_MS,
  STUDY_STATE_EVENT,
  studyPartnerReducer,
  type StudyBuddyStatePayload,
} from "@/modules/learning/study-buddy";
import {
  acceptStudySession,
  endStudySession,
  type StudySession,
} from "@/modules/learning/study-session-service";

const STUDY_END_EVENT = "study:end";

interface UseStudyBuddyInput {
  sessionId: string | null;
  userId: string | null;
  lessonId: string | null;
  /** Só serve para detectar edição; o conteúdo nunca é enviado. */
  code: string;
  starterCode: string;
  running: boolean;
  summary: AssertRunSummary | null;
  totalCases: number;
}

/**
 * "Estudar junto" na lição (`?estudo=<id>`): entra na sessão, publica só o estado
 * local (atividade + placar) no canal privado e acompanha o parceiro.
 */
export function useStudyBuddy({
  sessionId,
  userId,
  lessonId,
  code,
  starterCode,
  running,
  summary,
  totalCases,
}: UseStudyBuddyInput) {
  const [session, setSession] = useState<StudySession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [partner, dispatch] = useReducer(studyPartnerReducer, INITIAL_STUDY_PARTNER_STATE);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const seqRef = useRef(0);
  const [instance] = useState(
    () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
  );
  const lastSentAtRef = useRef(0);
  const pendingTimerRef = useRef<number | null>(null);

  // Código no momento do último resultado: editar depois volta a "escrevendo".
  const [runMark, setRunMark] = useState<{ summary: AssertRunSummary | null; code: string }>(
    () => ({ summary, code }),
  );
  if (runMark.summary !== summary) {
    setRunMark({ summary, code });
  }

  const activity = deriveStudyActivity({
    running,
    lastRunPassed: summary ? summary.passed : null,
    editedSinceRun: summary !== null && runMark.code !== code,
    hasEdits: code !== starterCode,
  });
  const passed = summary?.passedCount ?? 0;

  const latestRef = useRef({ activity, passed, totalCases });
  useEffect(() => {
    latestRef.current = { activity, passed, totalCases };
  });

  useEffect(() => {
    if (!sessionId || !userId) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    acceptStudySession(sessionId, client)
      .then((result) => {
        if (!cancelled) {
          setSession(result);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Não foi possível entrar no estudo.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, userId]);

  const live =
    Boolean(session && userId && lessonId) &&
    session?.status !== "ended" &&
    session?.lesson_id === lessonId;
  const liveSessionId = live ? (session?.id ?? null) : null;
  const partnerId = session?.partner?.id ?? null;

  const sendNow = useCallback(() => {
    const channel = channelRef.current;
    if (!channel || !subscribedRef.current || !userId) return;
    seqRef.current += 1;
    lastSentAtRef.current = Date.now();
    const payload: StudyBuddyStatePayload = {
      v: 1,
      userId,
      instance,
      seq: seqRef.current,
      activity: latestRef.current.activity,
      passed: Math.min(latestRef.current.passed, latestRef.current.totalCases),
      total: Math.min(latestRef.current.totalCases, 200),
      sentAt: lastSentAtRef.current,
    };
    void channel
      .send({ type: "broadcast", event: STUDY_STATE_EVENT, payload })
      .catch(() => undefined);
  }, [userId, instance]);

  const scheduleSend = useCallback(() => {
    if (pendingTimerRef.current !== null) return;
    const wait = Math.max(0, STUDY_BROADCAST_THROTTLE_MS - (Date.now() - lastSentAtRef.current));
    pendingTimerRef.current = window.setTimeout(() => {
      pendingTimerRef.current = null;
      sendNow();
    }, wait);
  }, [sendNow]);

  useEffect(() => {
    if (!liveSessionId || !partnerId || !userId) return;
    const client = getSupabaseClient();
    if (!client) return;

    const buildChannel = () => {
      const channel = client.channel(buildStudyChannelTopic(liveSessionId), {
        config: {
          private: true,
          broadcast: { self: false },
          presence: { key: userId },
        },
      });
      channelRef.current = channel;
      return channel
      .on("broadcast", { event: STUDY_STATE_EVENT }, (event) => {
        dispatch({
          type: "remote_state",
          payload: event?.payload,
          partnerId,
          receivedAt: Date.now(),
        });
      })
      .on("broadcast", { event: STUDY_END_EVENT }, (event) => {
        const by = (event?.payload as { userId?: unknown } | undefined)?.userId;
        if (by !== partnerId) return;
        setSession((current) => (current ? { ...current, status: "ended" } : current));
      })
      .on("presence", { event: "sync" }, () => {
        const online = Object.prototype.hasOwnProperty.call(channel.presenceState(), partnerId);
        dispatch(online ? { type: "presence", online: true, at: Date.now() } : { type: "partner_left" });
        // Quem chega depois recebe o estado atual sem esperar a próxima edição.
        if (online) scheduleSend();
      });
    };
    const closeChannel = openResilientChannel(client, buildChannel, {
      onStatus: (status) => {
        subscribedRef.current = status === "SUBSCRIBED";
        if (status === "SUBSCRIBED") {
          void channelRef.current?.track({ userId, at: Date.now() }).catch(() => undefined);
          sendNow();
        }
      },
    });

    return () => {
      subscribedRef.current = false;
      channelRef.current = null;
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      dispatch({ type: "reset" });
      closeChannel();
    };
  }, [liveSessionId, partnerId, userId, scheduleSend, sendNow]);

  // Mudou a atividade, o placar ou o código: avisa o parceiro (com limite de taxa).
  useEffect(() => {
    if (!liveSessionId) return;
    scheduleSend();
  }, [liveSessionId, activity, passed, totalCases, code, scheduleSend]);

  // "Escrevendo…" do parceiro decai sozinho sem novos sinais.
  useEffect(() => {
    if (!liveSessionId) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 2_000);
    return () => window.clearInterval(timer);
  }, [liveSessionId]);

  const end = useCallback(async () => {
    if (!session || !userId) return;
    setEnding(true);
    const channel = channelRef.current;
    if (channel && subscribedRef.current) {
      await channel
        .send({ type: "broadcast", event: STUDY_END_EVENT, payload: { userId } })
        .catch(() => undefined);
    }
    try {
      await endStudySession(session.id);
    } catch {
      // A sessão expira sozinha; sair localmente é o que importa aqui.
    } finally {
      setSession((current) => (current ? { ...current, status: "ended" } : current));
      setEnding(false);
    }
  }, [session, userId]);

  return {
    session,
    error,
    ending,
    isLive: live,
    partnerView: describeStudyPartner(partner, nowMs),
    end,
  };
}

export type StudyBuddyController = ReturnType<typeof useStudyBuddy>;

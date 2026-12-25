"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type {
  ClassroomLiveActivity,
  ClassroomLiveStatusRow,
} from "@/lib/supabase/database.types";
import {
  classroomLiveTopic,
  getMyActiveLiveSessions,
  listLiveStatuses,
  LIVE_STATUS_DEBOUNCE_MS,
  reportClassroomLiveStatus,
  type ActiveLiveSession,
} from "@/modules/classroom/classroom-live-service";

interface ReporterInput {
  lessonId: string | null;
  code: string;
  activity: ClassroomLiveActivity;
  passedCases: number;
  totalCases: number;
  enabled: boolean;
}

export interface ClassroomLiveReporter {
  session: ActiveLiveSession | null;
  shareCode: boolean;
  setShareCode: (value: boolean) => void;
  helpRequested: boolean;
  requestHelp: (message: string) => void;
  cancelHelp: () => void;
  teacherNote: { text: string; at: string } | null;
  dismissNote: () => void;
}

/**
 * Durante uma aula ao vivo da turma do aluno, envia status, testes e (se permitido)
 * o código da lição aberta ao professor e recebe as orientações dele.
 */
export function useClassroomLiveReporter(input: ReporterInput): ClassroomLiveReporter {
  const { lessonId, code, activity, passedCases, totalCases, enabled } = input;
  const [session, setSession] = useState<ActiveLiveSession | null>(null);
  const [shareCode, setShareCode] = useState(true);
  const [help, setHelp] = useState<{ on: boolean; message: string }>({ on: false, message: "" });
  const [teacherNote, setTeacherNote] = useState<{ text: string; at: string } | null>(null);
  const dismissedAtRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const client = getSupabaseClient();
    if (!client) return;
    let cancelled = false;
    getMyActiveLiveSessions(client)
      .then((sessions) => {
        if (cancelled) return;
        const asMember = sessions.filter((s) => s.role === "member");
        const match =
          asMember.find((s) => s.lesson_id && s.lesson_id === lessonId) ?? asMember[0] ?? null;
        setSession(match);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, lessonId]);

  // Orientações do professor e fim da aula chegam por postgres_changes (RLS: só a própria linha).
  useEffect(() => {
    if (!session) return;
    const client = getSupabaseClient();
    if (!client) return;
    const applyStatus = (row: Partial<ClassroomLiveStatusRow> | null) => {
      if (!row || !row.teacher_note || !row.teacher_note_at) return;
      if (row.teacher_note_at === dismissedAtRef.current) return;
      setTeacherNote({ text: row.teacher_note, at: row.teacher_note_at });
      if (row.help_requested === false) {
        setHelp((current) => (current.on ? { on: false, message: "" } : current));
      }
    };
    const buildChannel = () => client
      .channel(`${classroomLiveTopic(session.classroom_id)}`, {
        config: { private: true },
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "classroom_live_status",
          filter: `session_id=eq.${session.session_id}`,
        },
        (payload) => applyStatus(payload.new as Partial<ClassroomLiveStatusRow> | null),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "classroom_live_sessions",
          filter: `id=eq.${session.session_id}`,
        },
        (payload) => {
          const row = payload.new as { ended_at?: string | null } | null;
          if (row?.ended_at) setSession(null);
        },
      );
    return openResilientChannel(client, buildChannel, {
      // Orientação ou fim da aula podem ter chegado enquanto a rede estava fora.
      onResume: () => {
        void getMyActiveLiveSessions(client)
          .then((sessions) => {
            if (!sessions.some((item) => item.session_id === session.session_id)) {
              setSession((current) => (current === session ? null : current));
            }
          })
          .catch(() => undefined);
        void listLiveStatuses(session.session_id, client)
          .then((rows) => rows.forEach(applyStatus))
          .catch(() => undefined);
      },
    });
  }, [session]);

  const latestRef = useRef({ code, activity, passedCases, totalCases });
  useEffect(() => {
    latestRef.current = { code, activity, passedCases, totalCases };
  }, [code, activity, passedCases, totalCases]);

  useEffect(() => {
    if (!session) return;
    const client = getSupabaseClient();
    if (!client) return;
    const timer = window.setTimeout(() => {
      const latest = latestRef.current;
      void reportClassroomLiveStatus(
        {
          sessionId: session.session_id,
          lessonId,
          activity: latest.activity,
          passedCases: latest.passedCases,
          totalCases: latest.totalCases,
          codeSnapshot: shareCode ? latest.code : null,
          helpRequested: help.on,
          helpMessage: help.on ? help.message : null,
        },
        client,
      ).catch((error: unknown) => {
        // Aula encerrada no meio do caminho: some o aviso.
        if (error instanceof Error && /terminou/.test(error.message)) setSession(null);
      });
    }, LIVE_STATUS_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [session, lessonId, code, activity, passedCases, totalCases, shareCode, help]);

  const requestHelp = useCallback((message: string) => {
    setHelp({ on: true, message: message.trim().slice(0, 200) });
  }, []);
  const cancelHelp = useCallback(() => setHelp({ on: false, message: "" }), []);
  const dismissNote = useCallback(() => {
    setTeacherNote((current) => {
      if (current) dismissedAtRef.current = current.at;
      return null;
    });
  }, []);

  return {
    session,
    shareCode,
    setShareCode,
    helpRequested: help.on,
    requestHelp,
    cancelHelp,
    teacherNote,
    dismissNote,
  };
}

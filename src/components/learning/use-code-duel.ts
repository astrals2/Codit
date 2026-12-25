"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import type { CodeDuelRow } from "@/lib/supabase/database.types";
import {
  listMyCodeDuels,
  reportCodeDuelProgress,
  type CodeDuel,
} from "@/modules/learning/code-duel-service";

/** Duelo aberto na lição (via `?duelo=`), com o progresso do amigo em tempo real. */
export function useCodeDuel(duelId: string | null, userId: string | null) {
  const [duel, setDuel] = useState<CodeDuel | null>(null);

  const refresh = useCallback(async () => {
    if (!duelId || !userId) return;
    const client = getSupabaseClient();
    if (!client) return;
    try {
      const rows = await listMyCodeDuels(client);
      setDuel(rows.find((row) => row.id === duelId) ?? null);
    } catch {
      // Uma falha de rede não pode sumir com o duelo em andamento.
      setDuel((current) => (current?.id === duelId ? current : null));
    }
  }, [duelId, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    if (!duelId || !userId) return;
    const client = getSupabaseClient();
    if (!client) return;
    const buildChannel = () => client
      .channel(`codit:duel:${duelId}`, { config: { private: true } })
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "code_duels", filter: `id=eq.${duelId}` },
        (payload) => {
          const row = payload.new as Partial<CodeDuelRow> | null;
          if (!row) return;
          setDuel((current) => {
            if (!current) return current;
            const mine = row.challenger_id === userId;
            return {
              ...current,
              status: row.status ?? current.status,
              winner_id: row.winner_id ?? current.winner_id,
              started_at: row.started_at ?? current.started_at,
              ended_at: row.ended_at ?? current.ended_at,
              my_passed: Number((mine ? row.challenger_passed : row.opponent_passed) ?? current.my_passed),
              other_passed: Number((mine ? row.opponent_passed : row.challenger_passed) ?? current.other_passed),
              my_finished_ms: (mine ? row.challenger_finished_ms : row.opponent_finished_ms) ?? current.my_finished_ms,
              other_finished_ms: (mine ? row.opponent_finished_ms : row.challenger_finished_ms) ?? current.other_finished_ms,
            };
          });
        },
      );
    return openResilientChannel(client, buildChannel, {
      onResume: () => void refresh(),
    });
  }, [duelId, refresh, userId]);

  /** Chamar depois de `record_lesson_attempt`: a vitória exige submissão aprovada no banco. */
  const report = useCallback(
    async (passedCases: number) => {
      if (!duel || duel.status !== "active") return;
      const client = getSupabaseClient();
      if (!client) return;
      try {
        await reportCodeDuelProgress(duel.id, passedCases, client);
      } finally {
        await refresh();
      }
    },
    [duel, refresh],
  );

  return { duel, report, refresh };
}

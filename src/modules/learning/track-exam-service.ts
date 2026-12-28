// Mini prova do fim de cada trilha: 5 questões de múltipla escolha corrigidas
// no servidor. O gabarito só volta depois da aprovação.
import { z } from "zod";
import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import type {
  GetTrackExamRpcResult,
  SubmitTrackExamRpcResult,
} from "@/lib/supabase/database.types";
import { toLearningRpcError } from "@/modules/learning/rpc-errors";

const questionSchema = z.object({
  position: z.number().int(),
  prompt: z.string(),
  code: z.string().nullable().optional().transform((value) => value ?? null),
  code_language: z.string().nullable().optional().transform((value) => value ?? null),
  options: z.array(z.string()).min(2),
});

const examSchema = z.object({
  track_id: z.string(),
  is_unlocked: z.boolean(),
  lessons_total: z.number().int(),
  lessons_completed: z.number().int(),
  question_count: z.number().int(),
  pass_score: z.number().int(),
  passed: z.boolean(),
  best_score: z.number().int().nullable(),
  attempts: z.number().int(),
  retry_after: z.string().nullable(),
  questions: z.array(questionSchema),
});

const submitSchema = z.object({
  score: z.number().int(),
  total: z.number().int(),
  pass_score: z.number().int(),
  passed: z.boolean(),
  review: z.array(
    z.object({
      position: z.number().int(),
      chosen: z.number().int(),
      // Ausente em reprovação: o servidor não revela quais questões estavam certas.
      correct: z.boolean().optional(),
      correct_index: z.number().int().optional(),
      explanation: z.string().optional(),
    }),
  ),
  unlocked_tracks: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      difficulty: z.enum(["beginner", "intermediate", "advanced"]),
    }),
  ),
  retry_after: z.string().nullable(),
});

export async function getTrackExam(
  trackId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<GetTrackExamRpcResult> {
  const { data, error } = await client.rpc("get_track_exam", { p_track_id: trackId });
  if (error) throw toLearningRpcError(error, "Não foi possível carregar a mini prova.");
  const parsed = examSchema.safeParse(data);
  if (!parsed.success) throw toLearningRpcError(null, "A mini prova veio num formato inesperado.");
  return parsed.data;
}

export async function submitTrackExam(
  trackId: string,
  answers: readonly number[],
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SubmitTrackExamRpcResult> {
  const { data, error } = await client.rpc("submit_track_exam", {
    p_track_id: trackId,
    p_answers: [...answers],
  });
  if (error) throw toLearningRpcError(error, "Não foi possível enviar a mini prova.");
  const parsed = submitSchema.safeParse(data);
  if (!parsed.success) throw toLearningRpcError(null, "O resultado da mini prova veio num formato inesperado.");
  return parsed.data;
}

/** Nivelamento: mesmas questões da mini prova, antes das lições. Só abre níveis. */
export async function getTrackPlacement(
  trackId: string,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<GetTrackExamRpcResult> {
  const { data, error } = await client.rpc("get_track_placement", { p_track_id: trackId });
  if (error) throw toLearningRpcError(error, "Não foi possível carregar o nivelamento.");
  const parsed = examSchema.safeParse(data);
  if (!parsed.success) throw toLearningRpcError(null, "O nivelamento veio num formato inesperado.");
  return parsed.data;
}

export async function submitTrackPlacement(
  trackId: string,
  answers: readonly number[],
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<SubmitTrackExamRpcResult> {
  const { data, error } = await client.rpc("submit_track_placement", {
    p_track_id: trackId,
    p_answers: [...answers],
  });
  if (error) throw toLearningRpcError(error, "Não foi possível enviar o nivelamento.");
  const parsed = submitSchema.safeParse(data);
  if (!parsed.success) throw toLearningRpcError(null, "O resultado do nivelamento veio num formato inesperado.");
  return parsed.data;
}

/** Segundos até poder tentar de novo (0 quando já pode). */
export function secondsUntilRetry(retryAfter: string | null, now: number = Date.now()): number {
  if (!retryAfter) return 0;
  const at = Date.parse(retryAfter);
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

export function buildExamPath(trackSlug: string): string {
  return `/trilhas/prova?trilha=${encodeURIComponent(trackSlug)}`;
}

export function buildPlacementPath(trackSlug: string): string {
  return `${buildExamPath(trackSlug)}&nivelamento=1`;
}

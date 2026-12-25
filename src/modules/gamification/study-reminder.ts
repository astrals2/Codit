import { shiftDayKey, studyDayKey } from "@/modules/learning/study-day";

/**
 * Seleção do lembrete de estudo por push, espelho puro de
 * `public.send_study_reminders` (migração `20261226000004`). O cron roda a cada
 * 15 min; quem perdeu o minuto exato ainda recebe até 2 h depois do horário.
 * A sequência está viva quando o último estudo foi ontem (dia de estudo, em
 * Brasília): já estudou hoje ou sequência quebrada não recebem.
 */
export const STUDY_REMINDER_WINDOW_MINUTES = 120;

export interface StudyReminderCandidate {
  enabled: boolean;
  /** `HH:MM` no relógio local do aluno. */
  localTime: string;
  /** Minutos a leste de UTC (UTC-3 = -180). */
  tzOffsetMinutes: number;
  /** Dia local (`YYYY-MM-DD`) do último envio. */
  lastSentOn: string | null;
  currentStreak: number;
  /** Último dia de estudo (`profiles.last_activity_date`). */
  lastActivityDate: string | null;
}

export function isStudyReminderDue(candidate: StudyReminderCandidate, nowMs: number): boolean {
  if (!candidate.enabled || candidate.currentStreak <= 0) return false;
  if (candidate.lastActivityDate !== shiftDayKey(studyDayKey(new Date(nowMs)), -1)) return false;

  const local = new Date(nowMs + candidate.tzOffsetMinutes * 60_000);
  const localDate = local.toISOString().slice(0, 10);
  if (candidate.lastSentOn !== null && candidate.lastSentOn >= localDate) return false;

  const [hours = 0, minutes = 0] = candidate.localTime.split(":").map(Number);
  const target = hours * 60 + minutes;
  const current = local.getUTCHours() * 60 + local.getUTCMinutes();
  return current >= target && current < target + STUDY_REMINDER_WINDOW_MINUTES;
}

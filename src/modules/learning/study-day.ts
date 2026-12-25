/**
 * Dia de estudo: vira à meia-noite de Brasília, como `public.study_day()`.
 * Sequência, desafio diário, dupla e lembrete contam por ele. A meta diária usa o
 * dia local do aparelho (`localDayKey` sem fuso).
 */
export const STUDY_TIME_ZONE = "America/Sao_Paulo";

const HOUR_MS = 3_600_000;

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string | undefined): Intl.DateTimeFormat {
  const cacheKey = timeZone ?? "";
  let formatter = dayFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

/** `YYYY-MM-DD` do instante no fuso dado; vazio para data inválida. */
export function localDayKey(date: Date, timeZone?: string): string {
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const parts = dayFormatter(timeZone).formatToParts(date);
  const read = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

/** Meia-noite UTC da chave `YYYY-MM-DD`, só para contas de calendário. */
export function parseDayKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
}

/** Soma dias de calendário a uma chave `YYYY-MM-DD` (sem efeito de horário de verão). */
export function shiftDayKey(key: string, days: number): string {
  const date = parseDayKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Dia de estudo do instante. */
export function studyDayKey(now: Date = new Date()): string {
  return localDayKey(now, STUDY_TIME_ZONE);
}

/** Próxima meia-noite de Brasília: quando a sequência vira o dia. */
export function nextStreakCutoff(now: Date = new Date()): Date {
  const today = studyDayKey(now);
  let next = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  do {
    next += HOUR_MS;
  } while (studyDayKey(new Date(next)) === today);
  return new Date(next);
}

function dateOnly(value: string | null | undefined): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, 10)
    : null;
}

/** `>=`: um servidor ainda sem `study_day()` grava o dia seguinte depois das 21h. */
export function hasStudiedToday(
  lastActivityDate: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const last = dateOnly(lastActivityDate);
  return last !== null && last >= studyDayKey(now);
}

export function effectiveStreak(
  streak: number | null | undefined,
  lastActivityDate: string | null | undefined,
  now: Date = new Date(),
): number {
  const value =
    typeof streak === "number" && Number.isFinite(streak)
      ? Math.max(0, Math.floor(streak))
      : 0;
  const last = dateOnly(lastActivityDate);
  return last !== null && last >= shiftDayKey(studyDayKey(now), -1) ? value : 0;
}

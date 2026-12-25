/**
 * Widget Android de sequência e lição do dia (`StudyWidgetProvider`).
 *
 * O front monta um retrato pequeno do estudo (só números e o título da próxima
 * lição, nenhum dado pessoal) e o envia pela ponte `window.CoditNative.updateWidget`.
 * O Java valida tudo de novo antes de gravar em `SharedPreferences` privadas.
 * Fora do Android (Web, PWA, Tauri) ou em APK antigo sem o método, nada acontece.
 */

import { effectiveStreak, hasStudiedToday } from "@/modules/learning/study-day";

export interface WidgetSnapshot {
  streak: number;
  goalDone: number;
  goalTarget: number;
  studiedToday: boolean;
  nextLessonTitle: string | null;
  nextLessonHref: string | null;
  updatedAt: string;
}

export const WIDGET_PAYLOAD_VERSION = 1;
export const WIDGET_TITLE_MAX_CHARS = 80;
export const WIDGET_HREF_MAX_CHARS = 200;
/** O Java recusa payloads maiores que 2048 caracteres; aqui fica bem abaixo. */
export const WIDGET_PAYLOAD_MAX_CHARS = 1024;
export const WIDGET_PUBLISH_DEBOUNCE_MS = 800;
export const WIDGET_DEFAULT_HREF = "/trilhas";

const STREAK_MAX = 99_999;
const GOAL_MAX = 99;
// Mesma regra de `StudyWidgetProvider.isSafeHref` no Java.
const SAFE_HREF = /^\/trilhas(?:[/?#][A-Za-z0-9\-._~/?#=&%+!*'()]*)?$/;
// Controles C0/C1, DEL e marcas de direção bidi (evita texto invertido no widget).
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

export function isSafeWidgetHref(href: unknown): href is string {
  return (
    typeof href === "string" &&
    href.length > 0 &&
    href.length <= WIDGET_HREF_MAX_CHARS &&
    SAFE_HREF.test(href)
  );
}

function clampInt(value: unknown, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function cleanTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(UNSAFE_TEXT, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  // Corta por ponto de código para não partir emoji/surrogate ao meio.
  return Array.from(text).slice(0, WIDGET_TITLE_MAX_CHARS).join("").trim();
}

function cleanTimestamp(value: unknown, now: Date): string {
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return now.toISOString();
}

/** Normaliza o retrato e devolve o JSON que a ponte recebe. */
export function buildWidgetPayload(
  snapshot: WidgetSnapshot,
  now: Date = new Date(),
): string {
  const goalTarget = clampInt(snapshot.goalTarget, GOAL_MAX);
  const payload = {
    v: WIDGET_PAYLOAD_VERSION,
    streak: clampInt(snapshot.streak, STREAK_MAX),
    goalDone: Math.min(clampInt(snapshot.goalDone, GOAL_MAX), goalTarget),
    goalTarget,
    studiedToday: snapshot.studiedToday === true,
    nextLessonTitle: cleanTitle(snapshot.nextLessonTitle),
    nextLessonHref: isSafeWidgetHref(snapshot.nextLessonHref)
      ? snapshot.nextLessonHref
      : null,
    updatedAt: cleanTimestamp(snapshot.updatedAt, now),
  };
  const json = JSON.stringify(payload);
  // Rede de segurança: com os limites acima o JSON nunca chega perto disto.
  return json.length <= WIDGET_PAYLOAD_MAX_CHARS
    ? json
    : JSON.stringify({ ...payload, nextLessonTitle: null });
}

export interface WidgetSnapshotInput {
  profile: {
    current_streak: number | null | undefined;
    last_activity_date: string | null | undefined;
  };
  /** Lição que o app já sugere em "Continuar" (`getContinueLearningLesson`). */
  nextLesson: { title: string; slug: string } | null;
  /** Meta diária; ausente = desconhecida (o widget mostra só a sequência). */
  dailyGoal?: { done: number; target: number } | null;
  /** "Ocultar prévia" ligado: o widget não mostra o título da lição. */
  hideTitles?: boolean;
  now?: Date;
}

export function buildWidgetSnapshot(input: WidgetSnapshotInput): WidgetSnapshot {
  const now = input.now ?? new Date();
  const last = input.profile.last_activity_date;
  const next = input.nextLesson;
  return {
    streak: effectiveStreak(input.profile.current_streak, last, now),
    goalDone: input.dailyGoal?.done ?? 0,
    goalTarget: input.dailyGoal?.target ?? 0,
    studiedToday: hasStudiedToday(last, now),
    nextLessonTitle: next && !input.hideTitles ? next.title : null,
    nextLessonHref: next
      ? `/trilhas/licao?slug=${encodeURIComponent(next.slug)}`
      : WIDGET_DEFAULT_HREF,
    updatedAt: now.toISOString(),
  };
}

interface WidgetBridge {
  updateWidget?: (payloadJson: string) => void;
  clearWidget?: () => void;
}

function getWidgetBridge(): WidgetBridge | null {
  if (typeof window === "undefined" || !window) return null;
  return (window.CoditNative as WidgetBridge | undefined) ?? null;
}

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let lastSentKey: string | null = null;

/** Chave sem `updatedAt`: republicar o mesmo estado não gasta a ponte. */
function dedupeKey(payload: string): string {
  const parsed = JSON.parse(payload) as Record<string, unknown>;
  delete parsed.updatedAt;
  return JSON.stringify(parsed);
}

/** Envia o retrato ao widget (só Android), agrupando chamadas próximas. */
export function publishWidgetSnapshot(snapshot: WidgetSnapshot): void {
  if (typeof getWidgetBridge()?.updateWidget !== "function") return;
  const payload = buildWidgetPayload(snapshot);
  if (pendingTimer !== null) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    const key = dedupeKey(payload);
    if (key === lastSentKey) return;
    try {
      getWidgetBridge()?.updateWidget?.(payload);
      lastSentKey = key;
    } catch {
      // APK sem o método ou ponte indisponível: o widget fica como estava.
    }
  }, WIDGET_PUBLISH_DEBOUNCE_MS);
}

/** Volta o widget ao estado vazio (logout, conta excluída). Imediato. */
export function clearWidgetSnapshot(): void {
  if (pendingTimer !== null) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  lastSentKey = null;
  try {
    getWidgetBridge()?.clearWidget?.();
  } catch {
    // noop
  }
}

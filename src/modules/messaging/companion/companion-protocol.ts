// Codit Connect: o que o computador (host) e o celular (guest) trocam.
// Pelo canal privado passam só pedido, aprovação e negociação WebRTC. Com a ligação
// de pé, o estado das fontes vai pelo canal de dados dela, sem tocar no servidor.

import { z } from "zod";

export const COMPANION_ROUTE = "/conectar";
export const COMPANION_EVENT = "companion:signal";
export const COMPANION_CONTROL_CHANNEL = "control";

/** Sem a outra ponta por mais que isso, a ligação acabou. */
export const COMPANION_LOST_MS = 30_000;
/** O aviso pelo canal pode se perder: cada lado confere o estado no servidor. */
export const COMPANION_POLL_MS = 4_000;
/** Já aprovado, só interessa saber se foi revogado ou venceu. */
export const COMPANION_RECHECK_MS = 60_000;

export type CompanionEndReason =
  /** Encerrado neste aparelho. */
  | "closed"
  /** Encerrado no outro aparelho. */
  | "remote"
  | "expired"
  | "lost"
  | "failed";

const deviceId = z.string().min(8).max(64);
const sdp = z.string().min(1).max(100_000);
const seq = z.number().int().nonnegative();
const candidate = z.object({
  candidate: z.string().max(2_000),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().nullable().optional(),
});

export const companionSignalSchema = z.discriminatedUnion("kind", [
  z.object({ from: z.literal("guest"), deviceId, kind: z.literal("hello") }),
  z.object({ from: z.literal("host"), kind: z.literal("approved") }),
  z.object({ from: z.literal("guest"), deviceId, kind: z.literal("offer"), seq, sdp }),
  z.object({ from: z.literal("host"), kind: z.literal("answer"), seq, sdp }),
  z.object({
    from: z.enum(["guest", "host"]),
    deviceId: deviceId.optional(),
    kind: z.literal("candidate"),
    candidate,
  }),
  z.object({
    from: z.enum(["guest", "host"]),
    deviceId: deviceId.optional(),
    kind: z.literal("bye"),
  }),
]);

export type CompanionSignal = z.infer<typeof companionSignalSchema>;

const facingMode = z.enum(["user", "environment"]);

/** Celular: o que está ligado agora. */
export const companionMediaSchema = z.object({
  camera: z.boolean(),
  microphone: z.boolean(),
  facing: facingMode,
});
export type CompanionMedia = z.infer<typeof companionMediaSchema>;

/** Computador: o que está de fato indo para a chamada. */
export const companionUsageSchema = z.object({
  camera: z.boolean(),
  microphone: z.boolean(),
  muted: z.boolean(),
});
export type CompanionUsage = z.infer<typeof companionUsageSchema>;

export function parseControlMessage<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  if (typeof raw !== "string" || raw.length > 1_000) {
    return null;
  }
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const CODE_RE = /^[A-HJKMNP-Z2-9]{8}$/;

/** Aceita minúsculas, espaços e traço; `null` se não puder ser um código. */
export function normalizeCompanionCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  return CODE_RE.test(code) ? code : null;
}

export function formatCompanionCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** O segredo vai no fragmento: o navegador não o envia ao servidor nem no Referer. */
export function buildCompanionUrl(token: string, origin: string): string {
  return `${origin}${COMPANION_ROUTE}#t=${token}`;
}

export function readCompanionToken(hash: string): string | null {
  return hash.match(/^#t=([0-9a-f]{64})$/)?.[1] ?? null;
}

/** "Android · Chrome": só o bastante para reconhecer o próprio aparelho. */
export function describeCompanionDevice(userAgent: string): string {
  const device = (
    [
      [/iPhone/i, "iPhone"],
      [/iPad/i, "iPad"],
      [/Android/i, "Android"],
      [/Windows/i, "Windows"],
      [/Macintosh/i, "Mac"],
      [/Linux/i, "Linux"],
    ] as const
  ).find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = (
    [
      [/Edg/i, "Edge"],
      [/OPR|Opera/i, "Opera"],
      [/SamsungBrowser/i, "Samsung Internet"],
      [/Firefox|FxiOS/i, "Firefox"],
      [/Chrome|CriOS/i, "Chrome"],
      [/Safari/i, "Safari"],
    ] as const
  ).find(([pattern]) => pattern.test(userAgent))?.[1];
  return [device, browser].filter(Boolean).join(" · ").slice(0, 40);
}

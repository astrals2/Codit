import { z } from "zod";
import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import { assertHasAuthenticatedSession } from "@/lib/supabase/session-guard";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import { stripTerminalCodes } from "@/modules/sandbox/terminal-text";

export const REMOTE_RUNNER_LANGUAGES = [
  "nodejs",
  "java",
  "csharp",
  "cpp",
  "go",
  "rust",
  "php",
] as const;

export type RemoteRunnerLanguage = (typeof REMOTE_RUNNER_LANGUAGES)[number];

export const REMOTE_RUNNER_MAX_CODE_BYTES = 32 * 1024;
export const REMOTE_RUNNER_MAX_STDIN_BYTES = 4 * 1024;

export interface RemoteExecInput {
  language: RemoteRunnerLanguage;
  code: string;
  stdin?: string;
}

export interface RemoteExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  executionMs: number;
  truncated: boolean;
  timedOut: boolean;
  statusLabel: string;
}

const remoteExecResultSchema = z
  .object({
    stdout: z.string().default(""),
    stderr: z.string().default(""),
    exitCode: z.number().int().nullable().default(null),
    executionMs: z.number().nonnegative(),
    truncated: z.boolean().default(false),
    timedOut: z.boolean().default(false),
    statusLabel: z.string().trim().min(1),
  })
  .refine((val) => !("error" in val), {
    message: "Payload de erro não deve ser tratado como execução concluída.",
  });

export type RemoteRunnerErrorCode =
  | "service_not_configured"
  | "service_unavailable"
  | "rate_limited"
  | "timeout"
  | "unauthorized"
  | "validation_error"
  | "invalid_response"
  | "unknown";

const REMOTE_ERROR_CODES = new Set<RemoteRunnerErrorCode>([
  "service_not_configured",
  "service_unavailable",
  "rate_limited",
  "timeout",
  "unauthorized",
  "validation_error",
  "invalid_response",
  "unknown",
]);

function normalizeRemoteErrorCode(
  rawCode: unknown,
  status: number,
): RemoteRunnerErrorCode {
  if (
    typeof rawCode === "string" &&
    REMOTE_ERROR_CODES.has(rawCode as RemoteRunnerErrorCode)
  ) {
    return rawCode as RemoteRunnerErrorCode;
  }
  if (status === 429) return "rate_limited";
  if (status === 401) return "unauthorized";
  if (status === 504) return "timeout";
  if (status === 503 || status === 502) return "service_unavailable";
  if (status === 400 || status === 413) return "validation_error";
  return "unknown";
}

/**
 * O cliente escreve a mensagem a partir do código de erro da Edge Function: o
 * texto do servidor só é usado quando o código é desconhecido (I18N-01).
 */
export function describeRemoteRunnerError(
  code: RemoteRunnerErrorCode,
  retryAfterSeconds: number | null,
  serverText: string,
): string {
  switch (code) {
    case "rate_limited":
      return retryAfterSeconds
        ? `Limite de execuções remotas atingido. Tente de novo em ${retryAfterSeconds}s.`
        : "Limite de execuções remotas atingido. Aguarde alguns segundos e tente novamente.";
    case "service_not_configured":
      return "A execução remota não está disponível neste ambiente.";
    case "service_unavailable":
      return "O serviço de execução remota está indisponível no momento. Tente de novo em instantes.";
    case "timeout":
      return "O código demorou demais para terminar e foi interrompido.";
    case "unauthorized":
      return "Entre na sua conta para executar código remotamente.";
    case "validation_error":
      return serverText || "O código enviado não pôde ser executado. Confira a linguagem e o tamanho.";
    default:
      return serverText || "Não foi possível executar o código remotamente agora.";
  }
}

export class RemoteRunnerError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;
  readonly code: RemoteRunnerErrorCode;

  constructor(
    message: string,
    status: number = 500,
    retryAfterSeconds: number | null = null,
    code?: RemoteRunnerErrorCode,
  ) {
    super(message);
    this.name = "RemoteRunnerError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
    this.code = code ?? normalizeRemoteErrorCode(undefined, status);
  }
}

export function isRemoteRunnerLanguage(
  language: SandboxLanguage | string,
): language is RemoteRunnerLanguage {
  return (REMOTE_RUNNER_LANGUAGES as readonly string[]).includes(language);
}

function utf8Bytes(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).byteLength;
  }
  return value.length;
}

async function extractInvokeError(error: unknown): Promise<RemoteRunnerError> {
  if (typeof error === "object" && error !== null && "context" in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof (ctx as Response).json === "function") {
      const response = ctx as Response;
      const status =
        typeof response.status === "number" ? response.status : 500;
      try {
        const body = (await response.clone().json()) as {
          code?: unknown;
          error?: unknown;
          retryAfterSeconds?: unknown;
        };
        const retryAfter =
          typeof body?.retryAfterSeconds === "number" &&
          Number.isFinite(body.retryAfterSeconds)
            ? body.retryAfterSeconds
            : null;
        const code = normalizeRemoteErrorCode(body?.code, status);
        if (typeof body?.error === "string" && body.error.trim()) {
          return new RemoteRunnerError(
            describeRemoteRunnerError(code, retryAfter, body.error.trim()),
            status,
            retryAfter,
            code,
          );
        }
      } catch {
        // Fallback para mensagem padrão segura abaixo.
      }
      if (status === 429) {
        return new RemoteRunnerError(
          "Limite de execuções remotas atingido. Aguarde alguns segundos e tente novamente.",
          429,
          null,
          "rate_limited",
        );
      }
      if (status === 504) {
        return new RemoteRunnerError(
          "Tempo limite excedido ao aguardar o executor remoto.",
          504,
          null,
          "timeout",
        );
      }
      if (status === 503 || status === 502) {
        return new RemoteRunnerError(
          "Serviço de execução remota indisponível no momento.",
          status,
          null,
          "service_unavailable",
        );
      }
      if (status === 401) {
        return new RemoteRunnerError(
          "Entre na sua conta para executar código remoto.",
          401,
          null,
          "unauthorized",
        );
      }
    }
  }
  return new RemoteRunnerError(
    "Não foi possível executar o código remotamente agora. Tente novamente em instantes.",
    503,
    null,
    "service_unavailable",
  );
}

async function refreshRemoteSessionToken(
  supabase: CoditSupabaseClient,
): Promise<string | null> {
  if (typeof supabase.auth?.refreshSession !== "function") {
    return null;
  }
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (error || !data.session?.access_token) {
      return null;
    }
    return data.session.access_token;
  } catch {
    return null;
  }
}

async function ensureFreshSessionIfExpiring(
  supabase: CoditSupabaseClient,
): Promise<string | null> {
  if (typeof supabase.auth?.getSession !== "function") {
    return null;
  }
  const { data } = await supabase.auth.getSession();
  const expiresAtSec = data.session?.expires_at;
  const isExpiringSoon =
    typeof expiresAtSec === "number" &&
    Number.isFinite(expiresAtSec) &&
    expiresAtSec * 1000 <= Date.now() + 60_000;
  if (!isExpiringSoon) {
    return null;
  }
  return refreshRemoteSessionToken(supabase);
}

const NOT_CONFIGURED_TTL_MS = 5 * 60 * 1000;
const NOT_CONFIGURED_MESSAGE =
  "A execução remota de linguagens compiladas ainda não está configurada neste ambiente.";
let notConfiguredSince: number | null = null;

/** Limpa o cache de "serviço não configurado" (uso em testes). */
export function resetRemoteRunnerAvailabilityCache(): void {
  notConfiguredSince = null;
}

/**
 * Envia código para a Edge Function autenticada `code-runner` (nunca direto ao Judge0/Piston).
 * Após um `service_not_configured`, evita novas chamadas de rede por 5 minutos.
 */
export async function runRemoteCode(
  input: RemoteExecInput,
  client?: CoditSupabaseClient,
): Promise<RemoteExecResult> {
  if (
    notConfiguredSince !== null &&
    Date.now() - notConfiguredSince < NOT_CONFIGURED_TTL_MS
  ) {
    throw new RemoteRunnerError(
      NOT_CONFIGURED_MESSAGE,
      503,
      null,
      "service_not_configured",
    );
  }
  try {
    return await executeRemoteCode(input, client);
  } catch (err) {
    if (
      err instanceof RemoteRunnerError &&
      err.code === "service_not_configured"
    ) {
      notConfiguredSince = Date.now();
    }
    throw err;
  }
}

async function executeRemoteCode(
  input: RemoteExecInput,
  client?: CoditSupabaseClient,
): Promise<RemoteExecResult> {
  if (!isRemoteRunnerLanguage(input.language)) {
    throw new RemoteRunnerError(
      "Linguagem não suportada para execução remota.",
      400,
    );
  }

  if (!input.code.trim()) {
    throw new RemoteRunnerError("Escreva algum código antes de executar.", 400);
  }

  if (utf8Bytes(input.code) > REMOTE_RUNNER_MAX_CODE_BYTES) {
    throw new RemoteRunnerError(
      `O código excede o limite de ${Math.round(REMOTE_RUNNER_MAX_CODE_BYTES / 1024)} KB.`,
      413,
    );
  }

  const stdin = input.stdin ?? "";
  if (utf8Bytes(stdin) > REMOTE_RUNNER_MAX_STDIN_BYTES) {
    throw new RemoteRunnerError(
      `A entrada (stdin) excede o limite de ${Math.round(REMOTE_RUNNER_MAX_STDIN_BYTES / 1024)} KB.`,
      413,
    );
  }

  const supabase = client ?? requireSupabaseClient();
  await assertHasAuthenticatedSession(
    supabase,
    () =>
      new RemoteRunnerError(
        "Entre na sua conta para executar linguagens compiladas.",
        401,
      ),
  );

  if (typeof supabase.functions?.invoke !== "function") {
    throw new RemoteRunnerError(
      "Execução remota indisponível neste ambiente.",
      503,
    );
  }

  const refreshedEarlyToken = await ensureFreshSessionIfExpiring(supabase);
  const requestBody = {
    language: input.language,
    code: input.code,
    stdin,
  };

  let { data, error } = await supabase.functions.invoke(
    "code-runner",
    refreshedEarlyToken
      ? {
          body: requestBody,
          headers: { Authorization: `Bearer ${refreshedEarlyToken}` },
        }
      : { body: requestBody },
  );

  if (error) {
    const firstErr = await extractInvokeError(error);
    if (firstErr.status === 401) {
      const freshToken = await refreshRemoteSessionToken(supabase);
      if (freshToken) {
        const retryRes = await supabase.functions.invoke("code-runner", {
          body: requestBody,
          headers: { Authorization: `Bearer ${freshToken}` },
        });
        data = retryRes.data;
        error = retryRes.error;
        if (error) {
          const retryErr = await extractInvokeError(error);
          if (retryErr.status === 401) {
            throw new RemoteRunnerError(
              "Sua sessão expirou. Saia e entre novamente na sua conta para executar código remoto.",
              401,
              null,
              "unauthorized",
            );
          }
          throw retryErr;
        }
      } else {
        throw new RemoteRunnerError(
          "Sua sessão expirou. Saia e entre novamente na sua conta para executar código remoto.",
          401,
          null,
          "unauthorized",
        );
      }
    } else {
      throw firstErr;
    }
  }

  if (
    typeof data === "object" &&
    data !== null &&
    "error" in data &&
    typeof (data as { error?: unknown }).error === "string"
  ) {
    const errPayload = data as { error: string; code?: unknown };
    const code = normalizeRemoteErrorCode(errPayload.code, 502);
    throw new RemoteRunnerError(
      describeRemoteRunnerError(code, null, errPayload.error.trim()),
      502,
      null,
      code,
    );
  }

  const parsed = remoteExecResultSchema.safeParse(data);
  if (!parsed.success) {
    throw new RemoteRunnerError(
      "Resposta inesperada do serviço de execução remota.",
      502,
      null,
      "invalid_response",
    );
  }

  return {
    ...parsed.data,
    stdout: stripTerminalCodes(parsed.data.stdout),
    stderr: stripTerminalCodes(parsed.data.stderr),
  };
}

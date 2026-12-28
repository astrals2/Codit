import { NextResponse } from "next/server";

export const dynamic = "force-static";

/**
 * Com `output: "export"` esta rota vira um JSON fixo gravado no build.
 * `scope: "static"` deixa claro que ela só confirma que o front publicado
 * responde e qual versão está no ar; não testa Supabase nem Edge Functions.
 * `timestamp` é o horário do build.
 */
export interface HealthCheckPayload {
  status: "ok";
  scope: "static";
  service: "codit";
  version: string;
  timestamp: string;
}

export async function GET(): Promise<NextResponse<HealthCheckPayload>> {
  return NextResponse.json(
    {
      status: "ok",
      scope: "static",
      service: "codit",
      version: "0.1.62",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

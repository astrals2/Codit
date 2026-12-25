/**
 * Supabase Edge Function: storage-cleanup
 * Apaga os arquivos sem dono com mais de 24 h: mídia de perfil sem referência em
 * `profiles` e anexos de conversa sem mensagem. Chamada só pelo pg_cron
 * (`public.invoke_profile_media_cleanup()`, migração `20261212000003`).
 *
 * Publicar com `--no-verify-jwt`: a autenticação é o cabeçalho
 * `x-codit-cron-secret`, comparado em tempo constante.
 *
 * Segredos (Supabase Secrets):
 *   - STORAGE_CLEANUP_SECRET (o mesmo valor de `codit_storage_cleanup_secret` no Vault)
 *   - SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (automáticos no Supabase)
 */

const TARGETS = [
  { bucket: "profile-media", listRpc: "list_orphan_profile_media" },
  { bucket: "chat-attachments", listRpc: "list_orphan_chat_attachments" },
];
const BATCH_SIZE = 100;
const MAX_ROUNDS = 10;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return new Uint8Array(digest);
}

/** Compara os hashes byte a byte sem sair cedo, para não vazar o segredo por tempo. */
async function secretsMatch(received: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(received), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

interface OrphanRow {
  name: string;
  size_bytes: number;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return json(405, { error: "Método não permitido." });
  }

  const configured = Deno.env.get("STORAGE_CLEANUP_SECRET")?.trim() ?? "";
  const received = req.headers.get("x-codit-cron-secret")?.trim() ?? "";
  if (configured.length < 16 || !received || !(await secretsMatch(received, configured))) {
    return json(401, { error: "Não autorizado." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceKey) {
    return json(500, { error: "Configuração ausente." });
  }
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  let removed = 0;
  let freedBytes = 0;
  const failures: { bucket: string; step: "list" | "delete"; status: number }[] = [];
  for (const { bucket, listRpc } of TARGETS) {
    let bucketRemoved = 0;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const listResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/${listRpc}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ p_min_age_hours: 24, p_limit: BATCH_SIZE }),
      });
      if (!listResponse.ok) {
        failures.push({ bucket, step: "list", status: listResponse.status });
        break;
      }
      const rows = (await listResponse.json()) as OrphanRow[];
      if (!Array.isArray(rows) || rows.length === 0) break;

      const deleteResponse = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}`, {
        method: "DELETE",
        headers,
        body: JSON.stringify({ prefixes: rows.map((row) => row.name) }),
      });
      if (!deleteResponse.ok) {
        failures.push({ bucket, step: "delete", status: deleteResponse.status });
        break;
      }
      bucketRemoved += rows.length;
      freedBytes += rows.reduce((total, row) => total + (Number(row.size_bytes) || 0), 0);
      if (rows.length < BATCH_SIZE) break;
    }
    removed += bucketRemoved;
    console.log(JSON.stringify({ event: "storage_cleanup", bucket, removed: bucketRemoved }));
  }

  if (failures.length > 0) {
    return json(502, { error: "Limpeza incompleta.", failures, removed, freedBytes });
  }
  return json(200, { removed, freedBytes });
});

import type { CoditSupabaseClient } from "@/lib/supabase/client";
import type { SandboxLanguage } from "@/lib/supabase/database.types";

export interface RecentProject {
  id: string;
  title: string;
  primary_language: SandboxLanguage;
  updated_at: string;
}

/** Só o necessário para a lista da página inicial: o código não é baixado. */
export async function listRecentProjects(
  userId: string,
  client: CoditSupabaseClient,
  limit = 3,
): Promise<RecentProject[]> {
  const { data, error } = await client
    .from("sandbox_projects")
    .select("id, title, primary_language, updated_at")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

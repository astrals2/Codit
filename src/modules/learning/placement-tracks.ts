import { getSupabaseClient, type CoditSupabaseClient } from "@/lib/supabase/client";
import type { TrackRow } from "@/lib/supabase/database.types";
import { fetchTrackUnlockMap, isTutorialTrack } from "@/modules/learning/track-unlock";

export type PlacementTrack = Pick<TrackRow, "id" | "slug" | "title" | "language" | "category">;

/** Uma trilha iniciante com prova por linguagem. Vazio quando nada está disponível. */
export async function fetchPlacementTracks(
  client: CoditSupabaseClient | null = getSupabaseClient(),
): Promise<PlacementTrack[]> {
  if (!client) return [];
  try {
    const [{ data }, unlockMap] = await Promise.all([
      client
        .from("tracks")
        .select("id, slug, title, language, category")
        .eq("is_published", true)
        .eq("difficulty", "beginner")
        .is("classroom_id", null)
        .order("order_index", { ascending: true }),
      fetchTrackUnlockMap(client),
    ]);
    const byLanguage = new Map<string, PlacementTrack>();
    for (const track of (data ?? []) as PlacementTrack[]) {
      if (isTutorialTrack(track) || byLanguage.has(track.language)) continue;
      if ((unlockMap?.get(track.id)?.examQuestionCount ?? 0) > 0) byLanguage.set(track.language, track);
    }
    return [...byLanguage.values()];
  } catch {
    return [];
  }
}

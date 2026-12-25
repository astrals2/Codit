import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { mapSupabaseDatabaseError } from "@/lib/supabase/errors";
import { unregisterCurrentWebPushDevice } from "@/modules/notifications/web-push-service";

/**
 * Exclui a conta e, só depois de o servidor confirmar, solta o que ficou neste
 * aparelho e no Storage: se a exclusão falhar, a pessoa não perde fotos nem avisos.
 */
export async function deleteOwnAccount(
  userId: string,
  confirmUsername: string,
  client: CoditSupabaseClient,
): Promise<void> {
  const bucket = client.storage.from("profile-media");
  const { data: files } = await bucket
    .list(userId, { limit: 1000 })
    .catch(() => ({ data: null }));
  const mediaPaths = (files ?? [])
    .filter((file) => file.name && !file.name.startsWith("."))
    .map((file) => `${userId}/${file.name}`);

  const { error, status } = await client.rpc("delete_my_account", {
    p_confirm_username: confirmUsername.trim(),
  });
  if (error) {
    throw new Error(
      mapSupabaseDatabaseError(error, {
        status,
        table: "profiles",
        operation: "privacy.deleteOwnAccount",
        silent: true,
      }),
    );
  }

  // A sessão ainda vale por alguns minutos; o que sobrar sai na limpeza diária do Storage.
  if (mediaPaths.length > 0) {
    await bucket.remove(mediaPaths).catch(() => undefined);
  }
  await unregisterCurrentWebPushDevice(client).catch(() => undefined);
}

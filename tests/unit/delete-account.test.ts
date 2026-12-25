import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { deleteOwnAccount } from "@/modules/privacy/delete-account";

const unregister = vi.hoisted(() => vi.fn());
vi.mock("@/modules/notifications/web-push-service", () => ({
  unregisterCurrentWebPushDevice: unregister,
}));

function fakeClient(rpcError: { code?: string; message: string } | null) {
  const steps: string[] = [];
  const remove = vi.fn(async (paths: string[]) => {
    steps.push(`apagar ${paths.join(",")}`);
    return { data: [], error: null };
  });
  const client = {
    storage: {
      from: () => ({
        list: vi.fn(async () => ({
          data: [{ name: "avatar.webp" }, { name: ".emptyFolderPlaceholder" }],
          error: null,
        })),
        remove,
      }),
    },
    rpc: vi.fn(async () => {
      steps.push("excluir conta");
      return {
        data: rpcError ? null : true,
        error: rpcError,
        status: rpcError ? 400 : 200,
      };
    }),
  } as unknown as CoditSupabaseClient;
  return { client, steps, remove };
}

describe("deleteOwnAccount", () => {
  beforeEach(() => {
    unregister.mockReset();
    unregister.mockResolvedValue(undefined);
  });

  it("apaga as fotos e desliga os avisos só depois de a conta ser excluída", async () => {
    const { client, steps } = fakeClient(null);
    unregister.mockImplementation(
      async () => void steps.push("desligar avisos"),
    );
    await deleteOwnAccount("u1", " @ana ", client);
    expect(steps).toEqual([
      "excluir conta",
      "apagar u1/avatar.webp",
      "desligar avisos",
    ]);
    expect(client.rpc).toHaveBeenCalledWith("delete_my_account", {
      p_confirm_username: "@ana",
    });
  });

  it("se a exclusão falhar, a pessoa continua com fotos e avisos", async () => {
    const { client, remove } = fakeClient({
      message: "TypeError: Failed to fetch",
    });
    await expect(deleteOwnAccount("u1", "ana", client)).rejects.toThrow(
      /conex|internet|rede/i,
    );
    expect(remove).not.toHaveBeenCalled();
    expect(unregister).not.toHaveBeenCalled();
  });
});

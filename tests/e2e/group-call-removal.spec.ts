import { chromium, expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  resolveLocalSupabaseEnv,
  signUpViaUi,
} from "./helpers/supabase-local";

/** Pacotes de áudio recebidos até agora, somando todas as conexões da página. */
const audioReceived = (page: Page) =>
  page.evaluate(async () => {
    let packets = 0;
    for (const connection of (window as unknown as { __pcs: RTCPeerConnection[] }).__pcs) {
      for (const report of (await connection.getStats()).values()) {
        if (report.type === "inbound-rtp" && report.kind === "audio") packets += report.packetsReceived;
      }
    }
    return packets;
  });

async function hearsNow(page: Page) {
  const before = await audioReceived(page);
  await page.waitForTimeout(1_000);
  return (await audioReceived(page)) > before;
}

test("quem é removido do grupo durante a chamada para de ouvir, e os outros continuam", async ({
  baseURL,
  launchOptions,
}) => {
  test.setTimeout(120_000);
  const browser = await chromium.launch({
    ...launchOptions,
    args: [
      ...(launchOptions.args ?? []),
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const admin = createServiceRoleClient();
  const createdIds: string[] = [];
  const users = ["dona", "fica", "sai"].map(makeUniqueUser);
  const pages: Page[] = [];

  try {
    for (const user of users) {
      const context = await browser.newContext({
        baseURL: baseURL!,
        locale: "pt-BR",
        permissions: ["microphone", "camera"],
      });
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      await page.addInitScript(() => {
        const connections: RTCPeerConnection[] = [];
        (window as unknown as { __pcs: RTCPeerConnection[] }).__pcs = connections;
        const Original = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Original {
          constructor(config?: RTCConfiguration) {
            super(config);
            connections.push(this);
          }
        };
      });
      await signUpViaUi(page, user);
      createdIds.push((await findUserIdByEmail(admin, user.email))!);
      pages.push(page);
    }
    const [owner, stays, removed] = pages as [Page, Page, Page];
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[2]!);

    const env = resolveLocalSupabaseEnv();
    const ownerApi = createClient(env.url, env.anonKey, { auth: { persistSession: false } });
    await ownerApi.auth.signInWithPassword({ email: users[0]!.email, password: users[0]!.password });
    const group = await ownerApi.rpc("create_group_conversation", {
      p_title: "Grupo da chamada",
      p_member_ids: createdIds.slice(1),
    });
    expect(group.error).toBeNull();

    for (const page of pages) {
      await page.goto("/mensagens");
      await page.getByText("Grupo da chamada").first().click();
    }
    await owner.getByRole("button", { name: "Iniciar chamada de voz" }).first().click();
    for (const page of [stays, removed]) {
      await page.getByRole("button", { name: "Atender", exact: true }).click();
    }
    for (const page of pages) await expect.poll(() => hearsNow(page), { timeout: 30_000 }).toBe(true);

    // Quem sai usa um cliente que ignora a própria remoção: o corte tem de vir dos outros.
    await removed.context().route(/\/rest\/v1\//, (route) => route.abort());
    const { data: conversation } = await admin
      .from("chat_conversations")
      .select("id")
      .eq("title", "Grupo da chamada")
      .eq("created_by", createdIds[0]!)
      .single();
    const removal = await ownerApi.rpc("remove_or_leave_group_member", {
      p_conversation_id: conversation!.id,
      p_target_user_id: createdIds[2]!,
    });
    expect(removal.error).toBeNull();

    await expect.poll(() => hearsNow(removed), { timeout: 15_000 }).toBe(false);
    expect(await hearsNow(owner)).toBe(true);
    expect(await hearsNow(stays)).toBe(true);
    // O aplicativo de quem saiu tenta reconectar; os outros não respondem.
    await removed.waitForTimeout(6_000);
    expect(await hearsNow(removed)).toBe(false);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await browser.close();
  }
});

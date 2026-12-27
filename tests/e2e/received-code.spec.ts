import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  resolveLocalSupabaseEnv,
  signUpViaUi,
} from "./helpers/supabase-local";

test("código recebido no chat vira projeto, mas só roda quando a pessoa manda", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = createServiceRoleClient();
  const users = [makeUniqueUser("manda"), makeUniqueUser("recebe")];
  const createdIds: string[] = [];
  const contexts = await Promise.all(
    [0, 1].map(() => browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 768 } })),
  );
  const [senderPage, page] = await Promise.all(contexts.map((context) => context.newPage()));

  try {
    await signUpViaUi(senderPage!, users[0]!);
    await signUpViaUi(page!, users[1]!);
    for (const user of users) createdIds.push((await findUserIdByEmail(admin, user.email))!);
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);

    const env = resolveLocalSupabaseEnv();
    const sender = createClient(env.url, env.anonKey, { auth: { persistSession: false } });
    await sender.auth.signInWithPassword({ email: users[0]!.email, password: users[0]!.password });
    const conversation = await sender.rpc("get_or_create_direct_conversation", {
      p_friend_id: createdIds[1]!,
    });
    const sent = await sender.from("chat_messages").insert({
      conversation_id: conversation.data as string,
      sender_id: createdIds[0]!,
      message_type: "code",
      content: 'console.log("rodou " + (20 + 22));',
      metadata_json: { language: "javascript" },
    });
    expect(sent.error).toBeNull();

    await page!.goto("/mensagens");
    await page!.getByText("[Código] console.log").first().click();
    await page!.getByRole("button", { name: "Abrir como projeto" }).click();
    await expect(page!).toHaveURL(/\/projetos/, { timeout: 20_000 });

    const notice = page!.getByText("Este código veio de outra pessoa. Leia antes e execute quando quiser.");
    await expect(notice).toBeVisible({ timeout: 20_000 });
    await expect(page!.locator(".cm-content").first()).toContainText("console.log");
    await page!.waitForTimeout(1_500);
    await expect(page!.getByText("rodou 42")).toHaveCount(0);
    await expectNoSeriousA11yViolations(page!);

    await page!.getByRole("button", { name: "Executar", exact: true }).last().click();
    await expect(page!.getByText("rodou 42").first()).toBeVisible({ timeout: 15_000 });
    await expect(notice).toHaveCount(0);

    // O projeto é privado e da pessoa que o abriu.
    const { data } = await admin
      .from("sandbox_projects")
      .select("visibility,primary_language")
      .eq("user_id", createdIds[1]!)
      .single();
    expect(data).toEqual({ visibility: "private", primary_language: "javascript" });
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await Promise.all(contexts.map((context) => context.close()));
  }
});

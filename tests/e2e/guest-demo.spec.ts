import { expect, test, type Page } from "@playwright/test";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
} from "./helpers/supabase-local";

async function selectExample(page: Page, name: string) {
  await page.getByRole("group", { name: "Exemplos" }).getByRole("button", { name }).click();
  await expect(page.locator(".cm-content")).toBeVisible();
}

async function replaceEditorText(page: Page, text: string) {
  await page.locator(".cm-content").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test.describe("Demonstração sem conta", () => {
  test("roda, corrige e leva o código para a conta só depois de confirmar", async ({ page }) => {
    const admin = createServiceRoleClient();
    const user = makeUniqueUser("demo");
    const createdIds: string[] = [];
    const writes: string[] = [];
    page.on("request", (request) => {
      const isWrite = request.method() !== "GET" && request.method() !== "OPTIONS";
      if (isWrite && /\/(rest|functions)\/v1\//.test(request.url())) writes.push(request.url());
    });

    try {
      await page.goto("/demo");
      await selectExample(page, "Contador de iniciais");
      await page.getByRole("button", { name: "Rodar", exact: true }).click();
      await expect(page.locator("pre")).toContainText("'r': 4", { timeout: 60_000 });

      await replaceEditorText(page, 'print("rascunho da visita")');
      await page.getByRole("button", { name: "Rodar", exact: true }).click();
      await expect(page.locator("pre")).toHaveText("rascunho da visita", { timeout: 60_000 });
      await expect(page.getByText("Rascunho guardado neste navegador")).toBeVisible();

      // Outro exemplo não apaga o rascunho, nem recarregar a página.
      await selectExample(page, "Média das notas");
      await page.reload();
      await expect(page.locator(".cm-content")).toContainText("rascunho da visita");
      expect(writes).toEqual([]);
      expect(page.url()).toMatch(/\/demo\/?$/);

      await page.getByRole("button", { name: "Criar conta e salvar" }).click();
      await expect(page.locator("#codit-auth-fullname")).toBeVisible();
      await page.locator("#codit-auth-fullname").fill(user.fullName);
      await page.locator("#codit-auth-username").fill(user.username);
      await page.locator("#codit-auth-email").fill(user.email);
      await page.locator("#codit-auth-password").fill(user.password);
      await page.locator("#codit-auth-confirm-password").fill(user.password);
      await page.locator("#codit-auth-accept-terms").check();
      await page.locator('form button[type="submit"]').click();

      await expect(page).toHaveURL(/\/demo\/?$/, { timeout: 20_000 });
      const userId = await findUserIdByEmail(admin, user.email);
      if (userId) createdIds.push(userId);

      const card = page.getByRole("region", { name: "Salvar “Contador de iniciais” nos seus projetos?" });
      await expect(card).toBeVisible();
      const before = await admin.from("sandbox_projects").select("id").eq("user_id", userId!);
      expect(before.data).toEqual([]);

      await card.getByRole("button", { name: "Salvar projeto" }).click();
      // O `?projeto=` some do endereço assim que o estúdio abre: vale o projeto aberto.
      await expect(page).toHaveURL(/\/projetos\/?(\?|$)/, { timeout: 20_000 });
      await expect(page.locator(".cm-content").first()).toContainText("rascunho da visita", { timeout: 20_000 });
      const after = await admin
        .from("sandbox_projects")
        .select("visibility, files")
        .eq("user_id", userId!);
      expect(after.data).toHaveLength(1);
      expect(after.data![0]!.visibility).toBe("private");
      expect(JSON.stringify(after.data![0]!.files)).toContain("rascunho da visita");

      // O rascunho saiu do navegador: a pergunta não volta.
      await page.goto("/demo");
      await expect(page.locator(".cm-content")).toBeVisible();
      await expect(card).toHaveCount(0);
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });

  test("laço sem fim é interrompido e o botão volta a funcionar", async ({ page }) => {
    await page.goto("/demo");
    await selectExample(page, "Média das notas");
    await replaceEditorText(page, "while (true) {}");
    await page.getByRole("button", { name: "Rodar", exact: true }).click();
    await expect(page.locator("pre")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Voltar ao original" }).click();
    await page.getByRole("button", { name: "Rodar", exact: true }).click();
    await expect(page.locator("pre")).toContainText("Média: 8", { timeout: 30_000 });
  });
});

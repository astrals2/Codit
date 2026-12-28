import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
} from "./helpers/supabase-local";

const SOLUTION = `function saudar(nome) {
  const limpo = String(nome ?? "").trim();
  return limpo ? \`Olá, \${limpo}!\` : "Olá, estudante!";
}
`;

test.describe("Visitante nas trilhas e em turmas", () => {
  test("faz uma lição sem conta e o código atravessa o cadastro", async ({ page }) => {
    const admin = createServiceRoleClient();
    const user = makeUniqueUser("licao");
    const createdIds: string[] = [];
    const attempts: string[] = [];
    page.on("request", (request) => {
      if (/\/rpc\/record_lesson_attempt/.test(request.url())) attempts.push(request.url());
    });

    try {
      await page.goto("/trilhas");
      await expect(page.getByRole("list", { name: "Lições da trilha" })).toBeVisible();

      await page.goto("/trilhas/licao?slug=variaveis-e-saudacao");
      const editor = page.getByLabel("Código da solução em JavaScript");
      await expect(editor).toBeVisible();
      await editor.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText(SOLUTION);
      await page.getByRole("button", { name: "Executar testes" }).first().click();
      await expect(page.getByText("Este resultado ainda não está guardado.")).toBeVisible();
      expect(attempts).toEqual([]);

      await page.getByRole("link", { name: "Criar conta e guardar" }).click();
      await page.locator("#codit-auth-fullname").fill(user.fullName);
      await page.locator("#codit-auth-username").fill(user.username);
      await page.locator("#codit-auth-email").fill(user.email);
      await page.locator("#codit-auth-password").fill(user.password);
      await page.locator("#codit-auth-confirm-password").fill(user.password);
      await page.locator("#codit-auth-accept-terms").check();
      await page.locator('form button[type="submit"]').click();

      await expect(page).toHaveURL(/\/trilhas\/licao\/?\?slug=variaveis-e-saudacao/, {
        timeout: 20_000,
      });
      const userId = await findUserIdByEmail(admin, user.email);
      if (userId) createdIds.push(userId);
      await expect(editor).toContainText("Olá, estudante!");

      await page.getByRole("button", { name: "Executar testes" }).first().click();
      await expect
        .poll(async () => {
          const { data } = await admin
            .from("user_lesson_progress")
            .select("status")
            .eq("user_id", userId!);
          return data?.map((row) => row.status);
        })
        .toEqual(["completed"]);
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });

  test("experimenta o painel de turma com alunos de exemplo, sem enviar nada", async ({ page }) => {
    const writes: string[] = [];
    page.on("request", (request) => {
      const isWrite = request.method() !== "GET" && request.method() !== "OPTIONS";
      if (isWrite && /\/(rest|functions)\/v1\//.test(request.url())) writes.push(request.url());
    });
    await page.goto("/turmas");
    await expect(page.getByText("Exemplo com alunos inventados.")).toBeVisible();
    await page.getByRole("button", { name: /Caio/ }).click();
    await page.getByLabel("Orientação para Caio").fill("Olhe onde está o return.");
    await page.getByRole("button", { name: "Enviar orientação" }).click();
    await expect(page.getByText("Na lição, Caio veria:")).toBeVisible();
    await page.getByRole("button", { name: /Duda/ }).click();
    await expect(page.getByText("O aluno não está compartilhando o código.")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    expect(writes).toEqual([]);
  });
});

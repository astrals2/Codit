import { expect, test } from "@playwright/test";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

test.describe("Página inicial", () => {
  test("visitante edita o estúdio, vê a prévia mudar e continua em tela cheia", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Experimentar Codit" })).toHaveAttribute(
      "href",
      /^\/demo\/?$/,
    );

    const preview = page.frameLocator("#estudio iframe");
    await expect(preview.getByRole("heading", { name: "Casa" })).toBeVisible();
    const editor = page.getByLabel("Editor de index.html");
    await editor.fill((await editor.inputValue()).replace("Casa", "Tigres"));
    await expect(preview.getByRole("heading", { name: "Tigres" })).toBeVisible();

    await page.getByRole("button", { name: "Continuar na tela cheia" }).click();
    await expect(page).toHaveURL(/\/demo\/?\?exemplo=web/);
    await expect(page.getByText("Tigres").first()).toBeVisible();
  });

  test("acertar o desafio leva a um código parecido que roda", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "8", exact: true }).click();
    await page.getByRole("link", { name: "Rodar um código parecido" }).click();
    await expect(page).toHaveURL(/\/demo\/?\?exemplo=javascript/);
  });

  test("conta nova vê o painel, responde o objetivo uma vez e não é perguntada de novo", async ({
    page,
  }) => {
    const admin = createServiceRoleClient();
    const user = makeUniqueUser("inicio");
    const createdIds: string[] = [];
    try {
      await signUpViaUi(page, user);
      const userId = await findUserIdByEmail(admin, user.email);
      if (userId) createdIds.push(userId);

      await page.goto("/");
      const question = page.getByRole("heading", { name: "O que você quer fazer primeiro?" });
      await expect(question).toBeVisible();
      await expect(page.locator("#estudio")).toHaveCount(0);
      await page.getByRole("button", { name: /Já sei programar/ }).click();
      // Segundo passo opcional: provar o que já sabe ou ir direto aos projetos.
      await expect(page.getByRole("heading", { name: "Qual linguagem você já conhece?" })).toBeVisible();
      await page.getByRole("link", { name: "Ir para os projetos" }).click();
      await expect(page).toHaveURL(/\/projetos/);

      await page.goto("/");
      await expect(page.getByRole("heading", { name: /^Olá, / })).toBeVisible();
      await expect(question).toHaveCount(0);
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });
});

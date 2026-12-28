import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signInViaUi,
  signUpViaUi,
} from "./helpers/supabase-local";

const SOLUTION = `function saudar(nome) {
  const limpo = String(nome ?? "").trim();
  return limpo ? \`Olá, \${limpo}!\` : "Olá, estudante!";
}
`;

const LESSON = "/trilhas/licao?slug=variaveis-e-saudacao";
const editor = (page: Page) => page.getByLabel("Código da solução em JavaScript");
const runTests = (page: Page) =>
  page.getByRole("button", { name: "Executar testes" }).first().click();

async function write(page: Page, code: string) {
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(code);
}

test("erra, abre dicas, acerta e continua em outro aparelho, mesmo com o assistente fora do ar", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("jornada");
  const createdIds: string[] = [];
  const phone = await browser.newContext({ locale: "pt-BR", viewport: { width: 390, height: 844 } });

  try {
    await signUpViaUi(page, user);
    const userId = (await findUserIdByEmail(admin, user.email))!;
    createdIds.push(userId);

    // Assistente fora do ar: avisa e devolve o botão, sem girar para sempre.
    await page.route(/\/functions\/v1\/lesson-ai/, (route) => route.abort());
    await page.goto(LESSON);
    await expect(editor(page)).toBeVisible();
    await page.getByRole("button", { name: "Expandir" }).click();
    await page.getByRole("button", { name: "Pedir pista", exact: true }).click();
    await expect(page.locator("#octopy-tutor-dock-body").getByRole("alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pedir pista", exact: true })).toBeEnabled();

    // As dicas da lição não dependem dele.
    const hints = page.getByRole("region", { name: "Dicas" });
    await hints.getByRole("button", { name: "Abrir dica 1" }).click();
    await expect(hints.getByText(/método \.trim\(\)/)).toBeVisible();
    await expect(hints.getByText("Libera depois de mais 1 tentativa.")).toBeVisible();

    await write(page, "function saudar(nome) {\n  return nome; // primeira tentativa\n}\n");
    await runTests(page);
    await hints.getByRole("button", { name: "Abrir dica 2" }).click();
    await expect(hints.getByText(/Guarde const limpo/)).toBeVisible();
    await expect(hints.getByText("Libera depois de mais 2 tentativas.")).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    // No celular, a tentativa e as dicas abertas estão lá.
    const mobile = await phone.newPage();
    mobile.setDefaultTimeout(15_000);
    await signInViaUi(mobile, user.email, user.password);
    await mobile.goto(LESSON);
    await expect(editor(mobile)).toContainText("primeira tentativa");
    await expect(mobile.getByRole("region", { name: "Dicas" }).getByText(/Guarde const limpo/)).toBeVisible();
    await expectNoSeriousA11yViolations(mobile);
    await write(mobile, SOLUTION);
    await runTests(mobile);
    await expect(mobile.getByText("+50 XP").first()).toBeVisible({ timeout: 20_000 });

    // De volta ao computador: progresso, próxima lição e XP vêm do servidor.
    await page.goto(LESSON);
    await expect(editor(page)).toContainText("Olá, estudante!");
    await expect(page.getByRole("region", { name: "Dicas" }).getByText(/^Use const limpo/)).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Continuar lição" })).toBeVisible();
    await expect(page.getByText(/Continuar de onde parou: Variáveis/)).toHaveCount(0);
    await page.goto("/conta");
    await expect(page.locator("main")).toContainText(/XP total\s*50/);

    const { data } = await admin
      .from("user_lesson_progress")
      .select("status, attempts_count, hints_opened, xp_awarded")
      .eq("user_id", userId);
    expect(data).toEqual([{ status: "completed", attempts_count: 2, hints_opened: 2, xp_awarded: 50 }]);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await phone.close();
  }
});

import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const openFile = (page: Page, name: string) =>
  page.getByRole("complementary", { name: /Explorador/ }).getByText(name, { exact: true }).click();

test("trocar muito de arquivo não derruba a sessão, e dá para seguir o colega", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = createServiceRoleClient();
  const users = [makeUniqueUser("dona"), makeUniqueUser("colega")];
  const createdIds: string[] = [];
  const pages: Page[] = [];
  for (let i = 0; i < 2; i += 1) {
    const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    pages.push(page);
  }
  const [a, b] = pages as [Page, Page];

  try {
    await signUpViaUi(a, users[0]!);
    await signUpViaUi(b, users[1]!);
    for (const user of users) createdIds.push((await findUserIdByEmail(admin, user.email))!);
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);

    await a.goto("/projetos");
    await a.getByRole("button", { name: "Novo projeto" }).first().click();
    await a.getByRole("button", { name: "HTML / CSS / JS" }).click();
    await a.getByPlaceholder("Título do projeto (ex.: Calculadora de IMC)").fill(`Dupla ${users[0]!.username}`);
    await a.getByRole("button", { name: "Salvar projeto" }).click();
    await a.getByRole("button", { name: /^Colaborar/ }).click();
    const manage = a.getByRole("dialog", { name: /Colaboração em tempo real/ });
    await manage.getByRole("button", { name: "Convidar", exact: true }).click();
    await expect(manage.getByText("Convite pendente")).toBeVisible();
    await manage.getByRole("button", { name: "Fechar gerenciamento de colaboradores" }).click();
    await b.goto("/projetos");
    await b.getByRole("button", { name: "Aceitar", exact: true }).first().click();
    await b.getByRole("button", { name: "Abrir no Estúdio" }).click();
    for (const page of pages) await expect(page.getByLabel("2 pessoa(s) na sessão")).toBeVisible();

    // O Realtime encerra o canal de quem atualiza a presença mais de 5 vezes em 30 s.
    let dropped = false;
    const watch = a.getByText("Reconectando...").waitFor({ timeout: 12_000 }).then(
      () => (dropped = true),
      () => undefined,
    );
    for (let round = 0; round < 4; round += 1) {
      for (const name of ["styles.css", "script.js", "index.html"]) {
        await openFile(a, name);
        await a.waitForTimeout(250);
      }
    }
    await watch;
    expect(dropped).toBe(false);

    // Seguir: abre o arquivo do colega e acompanha as trocas dele.
    const current = (page: Page) => page.locator('button[aria-current="true"]').first();
    await openFile(a, "script.js");
    await b.getByRole("button", { name: /^Seguir .+ \(em script\.js\)$/ }).click();
    await expect(b.getByText(/^Seguindo /)).toBeVisible();
    await expect(current(b)).toHaveText(/script\.js/);
    await openFile(a, "styles.css");
    await expect(current(b)).toHaveText(/styles\.css/);
    await expectNoSeriousA11yViolations(b);

    // O trecho que o colega edita entra na tela, mesmo longe do começo.
    await a.locator(".cm-content").first().click();
    await a.keyboard.press("Control+End");
    await a.keyboard.insertText(`${"\n".repeat(80)}.fim { color: teal; }`);
    await expect(b.getByText(".fim").first()).toBeInViewport();
    await a.keyboard.press("Control+Home");
    await expect(b.getByText("system-ui").first()).toBeInViewport();

    // Escrever ou abrir outro arquivo devolve o controle a quem seguia.
    await b.locator(".cm-content").first().click();
    await expect(b.getByText(/^Seguindo /)).toHaveCount(0);
    await openFile(a, "index.html");
    await a.waitForTimeout(800);
    await expect(current(b)).toHaveText(/styles\.css/);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await Promise.all(pages.map((page) => page.context().close()));
  }
});

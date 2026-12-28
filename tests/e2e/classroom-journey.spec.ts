import { expect, test, type Page } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const LESSON = "/trilhas/licao?slug=variaveis-e-saudacao";

async function writeCode(page: Page, code: string) {
  await page.getByLabel("Código da solução em JavaScript").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(code);
  await page.getByRole("button", { name: "Executar testes" }).first().click();
}

test("professor cria a turma, aluno entra, trava, pede ajuda e recebe orientação; outra turma não vê nada", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const admin = createServiceRoleClient();
  const users = ["prof", "aluno", "outro"].map((name) => makeUniqueUser(name));
  const studentUser = users[1];
  const createdIds: string[] = [];
  const contexts = await Promise.all(
    users.map((_, index) =>
      browser.newContext({
        locale: "pt-BR",
        viewport: index === 1 ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      }),
    ),
  );
  const [teacher, student, other] = await Promise.all(contexts.map((context) => context.newPage()));
  for (const page of [teacher!, student!, other!]) page.setDefaultTimeout(15_000);

  try {
    await Promise.all([teacher!, student!, other!].map((page, index) => signUpViaUi(page, users[index]!)));
    for (const user of users) createdIds.push((await findUserIdByEmail(admin, user.email))!);

    await teacher!.goto("/turmas");
    await teacher!.getByLabel("Nova turma").fill("Lógica da jornada");
    await teacher!.getByRole("button", { name: "Criar", exact: true }).click();
    const code = (await teacher!.getByText(/Código: [A-Z0-9]{8}/).first().innerText()).match(/[A-Z0-9]{8}/)![0];
    await expect(teacher!.getByText("Nenhum aluno ainda.", { exact: false })).toBeVisible();

    // O aluno entra com o código, no celular; a tela do professor atualiza sozinha.
    await student!.goto("/turmas");
    await student!.getByLabel("Entrar com código").fill(code);
    await student!.keyboard.press("Enter");
    await expect(student!.getByRole("heading", { name: "Lógica da jornada" }).first()).toBeVisible();
    await expectNoSeriousA11yViolations(student!);
    await expect(teacher!.getByText(`@${studentUser!.username}`).first()).toBeVisible();

    await teacher!.getByRole("button", { name: "Iniciar aula" }).click();
    await expect(teacher!.getByText("Aguardando os alunos abrirem uma lição.")).toBeVisible();

    // Aluno trava e pede ajuda.
    await student!.goto(LESSON);
    await expect(student!.getByText("Aula ao vivo em Lógica da jornada")).toBeVisible();
    await writeCode(student!, "function saudar(nome) {\n  return nome; // travei aqui\n}\n");
    await student!.getByLabel("Mensagem para o professor").fill("Não sei tirar os espaços");
    await student!.getByRole("button", { name: "Pedir ajuda" }).first().click();
    await expect(student!.getByText("Pedido de ajuda enviado.", { exact: false })).toBeVisible();

    const board = teacher!.getByRole("list", { name: "Aula ao vivo" });
    const row = board.getByRole("button", { name: new RegExp(studentUser!.fullName) });
    await expect(row).toContainText("Pediu ajuda");
    await row.click();
    await expect(teacher!.getByText("Mensagem: Não sei tirar os espaços")).toBeVisible();
    await expect(teacher!.getByText("travei aqui", { exact: false })).toBeVisible();
    await expectNoSeriousA11yViolations(teacher!);

    // Orientação chega na lição aberta, sem recarregar.
    await teacher!.getByPlaceholder(`Orientação para @${studentUser!.username}`).fill("Use trim() no nome.");
    await teacher!.getByRole("button", { name: "Enviar orientação" }).click();
    await expect(student!.getByText("Use trim() no nome.")).toBeVisible();

    await writeCode(
      student!,
      'function saudar(nome) {\n  const limpo = String(nome ?? "").trim();\n  return limpo ? `Olá, ${limpo}!` : "Olá, estudante!";\n}\n',
    );
    await expect(row).toContainText("Concluiu", { timeout: 20_000 });

    // Outra pessoa que também dá aula não vê a turma nem os alunos.
    await other!.goto("/turmas");
    await expect(other!.getByText("Você ainda não participa de nenhuma turma.")).toBeVisible();
    await expect(other!.getByText("Lógica da jornada")).toHaveCount(0);

    // Aula encerrada: o aviso some para o aluno.
    await teacher!.getByRole("button", { name: "Encerrar aula" }).click();
    await expect(student!.getByText("Aula ao vivo em Lógica da jornada")).toHaveCount(0, { timeout: 45_000 });
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await Promise.all(contexts.map((context) => context.close()));
  }
});

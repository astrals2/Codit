import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const JS_SOLUTION = `function saudar(nome) {
  const limpo = String(nome ?? "").trim();
  if (!limpo) {
    return "Olá, estudante!";
  }
  return \`Olá, \${limpo}!\`;
}
`;

// Diferente do código inicial: o servidor recusa concluir a lição sem mudar nada.
const PYTHON_SOLUTION = `def calcular_media(notas):
    if not notas:
        return 0
    return sum(notas) / len(notas)

media = calcular_media([8.0, 9.0, 10.0])
print(f"Média: {media:.2f}")
`;

test.describe("Trilhas práticas: execução de lições JS e Python", () => {
  test("executa e conclui lição JavaScript e lição Python (Pyodide)", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    const admin = createServiceRoleClient();
    const user = makeUniqueUser("trilhas");
    const createdIds: string[] = [];

    try {
      await signUpViaUi(page, user);
      const userId = await findUserIdByEmail(admin, user.email);
      if (userId) createdIds.push(userId);

      // 1. Lição JavaScript
      await page.goto("/trilhas/licao?slug=variaveis-e-saudacao");
      const jsEditor = page.getByLabel("Código da solução em JavaScript");
      await expect(jsEditor).toBeVisible();
      await jsEditor.fill(JS_SOLUTION);

      await page.getByRole("button", { name: "Executar testes" }).click();
      await expect(
        page.getByRole("heading", { name: /^Passou n/ }),
      ).toBeVisible({ timeout: 25_000 });
      await expectNoSeriousA11yViolations(page);

      // 2. Lição Python (Pyodide WebAssembly Worker)
      await page.goto("/trilhas/licao?slug=python-listas-e-medias");
      const pyEditor = page.getByLabel("Código da solução em Python");
      await expect(pyEditor).toBeVisible();
      await pyEditor.fill(PYTHON_SOLUTION);

      await page.getByRole("button", { name: "Executar testes" }).click();
      await expect(
        page.getByRole("heading", { name: /^Passou n/ }),
      ).toBeVisible({ timeout: 90_000 });
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });
});

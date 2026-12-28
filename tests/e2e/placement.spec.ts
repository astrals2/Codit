import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const CORRECT = [0, 1, 2, 0, 1];

test("quem já programa passa no nivelamento e abre o próximo nível, só com o teclado", async ({ page }) => {
  test.setTimeout(90_000);
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("nivel");
  const suffix = Math.random().toString(36).slice(2, 8);
  const trackIds: string[] = [];
  const userIds: string[] = [];

  try {
    for (const difficulty of ["beginner", "intermediate"] as const) {
      const { data, error } = await admin
        .from("tracks")
        .insert({
          slug: `nivel-sql-${difficulty}-${suffix}`,
          title: difficulty === "beginner" ? `SQL básico ${suffix}` : `SQL avançando ${suffix}`,
          description: "Trilha de teste",
          language: "sql",
          difficulty,
          category: "programming",
          is_published: true,
        })
        .select("id")
        .single();
      expect(error).toBeNull();
      const id = (data as { id: string }).id;
      trackIds.push(id);
      await admin.from("lessons").insert({
        track_id: id,
        slug: `nivel-sql-licao-${difficulty}-${suffix}`,
        title: "Lição",
        order_index: 1,
        is_published: true,
      });
      await admin.from("track_exam_questions").insert(
        CORRECT.map((correct_index, index) => ({
          track_id: id,
          position: index + 1,
          prompt: `Pergunta ${index + 1}`,
          options: ["Opção A", "Opção B", "Opção C"],
          correct_index,
        })),
      );
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await signUpViaUi(page, user);
    const userId = await findUserIdByEmail(admin, user.email);
    if (userId) userIds.push(userId);

    await page.goto("/");
    await page.getByRole("button", { name: /Já sei programar/ }).press("Enter");
    await expect(page.getByRole("heading", { name: "Qual linguagem você já conhece?" })).toBeFocused();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("link", { name: "SQL", exact: true }).press("Enter");

    await expect(page.getByRole("heading", { name: `Nivelamento: SQL básico ${suffix}` })).toBeVisible();
    await page.getByRole("button", { name: "Começar" }).press("Enter");
    for (const [index, correct] of CORRECT.entries()) {
      await expect(page.getByRole("heading", { name: `Questão ${index + 1} de 5` })).toBeVisible();
      const option = page.getByRole("radio").nth(correct);
      await option.focus();
      await page.keyboard.press("Space");
      await expect(option).toBeChecked();
      if (index === 0) await expectNoSeriousA11yViolations(page);
      await page
        .getByRole("button", { name: index === 4 ? "Enviar respostas" : "Próxima" })
        .press("Enter");
    }

    await expect(page.getByRole("heading", { name: "Nível liberado" })).toBeVisible();
    await expect(page.getByText("Você acertou 5 de 5")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    await page.getByRole("link", { name: `SQL avançando ${suffix}` }).press("Enter");
    await expect(page.getByRole("heading", { name: new RegExp(`SQL avançando ${suffix}`) })).toBeVisible();
    await expect(page.getByText("Trilha bloqueada")).toHaveCount(0);

    // Quem já passou não refaz: a tela explica em vez de travar.
    await page.goto(`/trilhas/prova?trilha=nivel-sql-beginner-${suffix}&nivelamento=1`);
    await expect(page.getByRole("heading", { name: "Você já passou neste nivelamento" })).toBeVisible();
  } finally {
    await admin.from("tracks").delete().in("id", trackIds);
    await cleanupUsersByIds(admin, userIds);
  }
});

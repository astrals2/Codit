import { expect, test, type BrowserContext } from "@playwright/test";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

/** Banco fora do ar: `erro` responde 503, `mudo` aceita a conexão e não responde. */
async function breakDatabase(context: BrowserContext) {
  const state: { mode: "ok" | "erro" | "mudo" } = { mode: "erro" };
  await context.route(/\/rest\/v1\//, async (route) => {
    if (state.mode === "ok" || route.request().method() === "OPTIONS") return route.continue();
    if (state.mode === "mudo") return;
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: '{"message":"indisponível"}',
    });
  });
  return state;
}

const SCREENS = [
  { path: "/", message: "Não foi possível carregar seu progresso.", back: "Primeiros passos no Codit" },
  { path: "/trilhas", message: "Não foi possível carregar as trilhas.", back: "Fundamentos de JavaScript" },
  {
    path: "/trilhas/licao?slug=variaveis-e-saudacao",
    message: "Não foi possível abrir a lição.",
    back: "Casos de teste",
  },
  { path: "/turmas", message: "Não foi possível carregar suas turmas.", back: "Turma guardada" },
];

for (const mode of ["erro", "mudo"] as const) {
  test(`banco ${mode === "erro" ? "com erro" : "sem resposta"}: a tela explica, não mente e volta ao tentar de novo`, async ({
    page,
    context,
  }) => {
    test.setTimeout(150_000);
    const admin = createServiceRoleClient();
    const user = makeUniqueUser("queda");
    const createdIds: string[] = [];
    try {
      await signUpViaUi(page, user);
      const userId = (await findUserIdByEmail(admin, user.email))!;
      createdIds.push(userId);
      const classroom = await admin
        .from("classrooms")
        .insert({ owner_id: userId, name: "Turma guardada", invite_code: `Q${user.username.slice(-7)}`.toUpperCase() });
      expect(classroom.error).toBeNull();

      const database = await breakDatabase(context);
      database.mode = mode;
      const pages = await Promise.all(
        SCREENS.map(async (screen) => {
          const tab = await context.newPage();
          await tab.goto(screen.path);
          return { tab, screen };
        }),
      );
      for (const { tab, screen } of pages) {
        await expect(tab.getByText(screen.message).first(), screen.path).toBeVisible({ timeout: 40_000 });
        await expect(tab.getByText("Você ainda não participa de nenhuma turma.")).toHaveCount(0);
      }

      database.mode = "ok";
      for (const { tab, screen } of pages) {
        await tab.bringToFront();
        await tab.locator("main").getByRole("button", { name: "Tentar novamente" }).first().click();
        await expect(tab.getByText(screen.back).first(), screen.path).toBeVisible({ timeout: 20_000 });
      }
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });
}

for (const answer of ["sem resposta", "sessão recusada"] as const) {
  test(`token vencido e servidor de contas: ${answer}`, async ({ page, context }) => {
    test.setTimeout(90_000);
    const admin = createServiceRoleClient();
    const user = makeUniqueUser("volta");
    const createdIds: string[] = [];
    const lesson = "/trilhas/licao?slug=variaveis-e-saudacao";
    const account = page.locator("aside").getByText("Criar conta");
    try {
      await signUpViaUi(page, user);
      createdIds.push((await findUserIdByEmail(admin, user.email))!);
      await page.goto(lesson);
      await expect(page.getByText("Casos de teste").first()).toBeVisible();

      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      await context.route(/\/auth\/v1\/token/, (route) =>
        route.request().method() === "OPTIONS"
          ? route.fulfill({ status: 200, headers: cors })
          : answer === "sem resposta"
            ? route.abort("connectionfailed")
            : route.fulfill({
                status: 400,
                headers: cors,
                contentType: "application/json",
                body: '{"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}',
              }),
      );
      if (answer === "sem resposta") {
        await context.route(/\/rest\/v1\//, (route) => route.abort("connectionfailed"));
      }
      await page.evaluate(() => {
        const key = "codit-supabase-auth";
        const session = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }));
      });
      await page.goto(lesson);

      if (answer === "sem resposta") {
        // Rede ruim no dia seguinte: segue conectado e a lição guardada abre.
        await expect(page.getByText("Casos de teste").first()).toBeVisible({ timeout: 12_000 });
        await expect(account).toHaveCount(0);
      } else {
        await expect(account).toBeVisible();
      }
    } finally {
      await cleanupUsersByIds(admin, createdIds);
    }
  });
}

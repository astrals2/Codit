import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

const before = "const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;";
const now = "const a = 100;\nconst b = 2;\nconst c = 3;\nconst d = 400;";

test("traz de volta só um trecho de uma versão antiga", async ({ page }) => {
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("trecho");
  const createdIds: string[] = [];
  try {
    await signUpViaUi(page, user);
    const userId = (await findUserIdByEmail(admin, user.email))!;
    createdIds.push(userId);
    const { data: project, error } = await admin
      .from("sandbox_projects")
      .insert({
        user_id: userId,
        title: "Trechos",
        primary_language: "javascript",
        source_code: now,
        files: { "main.js": now },
        entry_file: "main.js",
        version: 2,
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    const version = await admin.from("sandbox_project_versions").insert({
      project_id: project!.id,
      user_id: userId,
      version: 1,
      title: "Trechos",
      primary_language: "javascript",
      source_code: before,
      files: { "main.js": before },
      entry_file: "main.js",
      summary: "primeira",
    });
    expect(version.error).toBeNull();

    await page.goto(`/projetos?projeto=${project!.id}`);
    const editor = page.locator(".cm-content").first();
    await expect(editor).toContainText("const a = 100;");
    // Projeto sem index.html: o arquivo principal roda, não aparece como texto na prévia.
    await expect(page.locator("iframe").first().contentFrame().getByText("const a")).toHaveCount(0);
    await page.getByRole("button", { name: /Histórico/ }).first().click();
    await page.getByRole("button", { name: "Comparar e restaurar" }).first().click();
    const parts = page.getByRole("button", { name: "Usar só este trecho da v1" });
    await expect(parts).toHaveCount(2);
    await expectNoSeriousA11yViolations(page);

    await parts.first().click();
    await expect(parts).toHaveCount(1);
    await expect(editor).toContainText("const a = 1;");
    await expect(editor).toContainText("const d = 400;");
    await expect
      .poll(
        async () =>
          (await admin.from("sandbox_projects").select("files").eq("id", project!.id).single()).data
            ?.files["main.js"],
        { timeout: 15_000 },
      )
      .toBe("const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 400;");
  } finally {
    await cleanupUsersByIds(admin, createdIds);
  }
});

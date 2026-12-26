import { expect, test, type Page } from "@playwright/test";
import { StudioDriver } from "./helpers/studio";
import {
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  signUpViaUi,
} from "./helpers/supabase-local";

async function withStudent(page: Page, run: () => Promise<void>) {
  const admin = createServiceRoleClient();
  const user = makeUniqueUser("runtime");
  const createdIds: string[] = [];
  try {
    await signUpViaUi(page, user);
    const userId = await findUserIdByEmail(admin, user.email);
    if (userId) createdIds.push(userId);
    await run();
  } finally {
    await cleanupUsersByIds(admin, createdIds);
  }
}

test.describe("Prévia do Estúdio: o que todo exercício usa", () => {
  test.setTimeout(90_000);

  test("JavaScript e HTML: laço infinito, prompt, formulário, localStorage e linha do erro", async ({
    page,
  }) => {
    await withStudent(page, async () => {
      const studio = await StudioDriver.open(page);

      await test.step("o laço infinito para sozinho e a página continua viva", async () => {
        await studio.run(
          "javascript",
          'console.log("antes");\nlet i = 0;\nwhile (true) i++;',
        );
        await expect(studio.console).toContainText(
          "O laço da linha 3 foi interrompido",
          {
            timeout: 15_000,
          },
        );
        await expect(studio.console).toContainText("antes");
        expect(await page.evaluate(() => 1 + 1)).toBe(2);
      });

      await test.step("prompt espera a resposta e o código recebe o que foi digitado", async () => {
        await studio.run(
          "javascript",
          'const nome = prompt("Qual é o seu nome?");\nconsole.log("Oi, " + nome);',
        );
        const question = studio.preview.getByRole("alertdialog");
        await expect(question).toContainText("Qual é o seu nome?");
        await question.getByRole("textbox").fill("Ana");
        await question.getByRole("button", { name: "OK" }).click();
        await expect(studio.console).toContainText("Oi, Ana");
      });

      await test.step("o erro diz o arquivo e a linha", async () => {
        await studio.run("javascript", "const a = 1;\nnaoExiste(a);");
        await expect(studio.console).toContainText(
          "ReferenceError: naoExiste is not defined (script.js, linha 2)",
        );
      });

      await test.step("o formulário envia e o localStorage continua na próxima execução", async () => {
        const html = `<form id="f"><input id="t"><button>Salvar</button></form>
<script>
f.addEventListener("submit", (e) => { e.preventDefault(); localStorage.setItem("nome", t.value); console.log("salvo"); });
console.log("guardado: " + localStorage.getItem("nome"));
</script>`;
        await studio.run("html_css_js", html);
        await expect(studio.console).toContainText("guardado: null");
        await studio.preview.locator("#t").fill("Bia");
        await studio.preview.getByRole("button", { name: "Salvar" }).click();
        await expect(studio.console).toContainText("salvo");
        await page
          .getByRole("button", { name: "Executar", exact: true })
          .first()
          .click();
        await expect(studio.console).toContainText("guardado: Bia");
      });
    });
  });

  test("React: a lista de tarefas clássica funciona", async ({ page }) => {
    await withStudent(page, async () => {
      const studio = await StudioDriver.open(page);
      await studio.run(
        "react",
        `import React, { useState } from "react";

export default function App() {
  const [texto, setTexto] = useState("");
  const [itens, setItens] = React.useState([]);
  function adicionar(e) { e.preventDefault(); setItens([...itens, texto]); setTexto(""); }
  return <form onSubmit={adicionar}>
    <input value={texto} onChange={(e) => setTexto(e.target.value)} />
    <button>Adicionar</button>
    <p>{texto}</p>
    <ul>{itens.map((item) => <li key={item}>{item}</li>)}</ul>
  </form>;
}`,
      );
      const field = studio.preview.getByRole("textbox");
      await field.fill("Estudar React");
      await expect(studio.preview.getByRole("paragraph")).toHaveText(
        "Estudar React",
      );
      await studio.preview.getByRole("button", { name: "Adicionar" }).click();
      await field.fill("Descansar");
      await field.press("Enter");
      await expect(studio.preview.getByRole("listitem")).toHaveText([
        "Estudar React",
        "Descansar",
      ]);
      await expect(field).toHaveValue("");

      await studio.run(
        "react",
        'import axios from "axios";\nexport default () => <p>oi</p>;',
      );
      await expect(studio.console).toContainText(
        'O pacote "axios" não existe na prévia',
      );
    });
  });
});

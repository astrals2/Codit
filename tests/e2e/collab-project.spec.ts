import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./helpers/axe";
import {
  acceptFriendshipBetween,
  cleanupUsersByIds,
  createServiceRoleClient,
  findUserIdByEmail,
  makeUniqueUser,
  resolveLocalSupabaseEnv,
  signUpViaUi,
} from "./helpers/supabase-local";

const editor = (page: Page) => page.locator(".cm-content").first();
/** Só o código: o cursor da outra pessoa mostra o nome dela no meio do texto. */
const text = (page: Page) =>
  editor(page).evaluate((node) =>
    [...node.querySelectorAll(".cm-line")]
      .map((line) => {
        const copy = line.cloneNode(true) as Element;
        copy.querySelectorAll(".cm-ySelectionCaret").forEach((caret) => caret.remove());
        return (copy.textContent ?? "").replace(/\u2060|\u200b/g, "");
      })
      .join("\n"),
  );

async function typeAtEnd(page: Page, value: string) {
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(value);
}

test("duas contas editam o mesmo projeto, uma cai e volta, e quem é removido perde o acesso", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const admin = createServiceRoleClient();
  const owner = makeUniqueUser("dona");
  const friend = makeUniqueUser("colega");
  const createdIds: string[] = [];
  const contextA = await browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 768 } });
  const contextB = await browser.newContext({ locale: "pt-BR", viewport: { width: 1366, height: 768 } });
  const a = await contextA.newPage();
  const b = await contextB.newPage();
  for (const page of [a, b]) page.setDefaultTimeout(15_000);

  // Rede da colega: com `down`, a conexão parece viva mas nada passa (como no celular).
  const sockets = new Set<WebSocketRoute>();
  const network = {
    down: false,
    cut: () => sockets.forEach((socket) => void socket.close({ code: 1001 })),
  };
  await b.routeWebSocket(/realtime/, (socket) => {
    if (network.down) {
      void socket.close({ code: 1001 });
      return;
    }
    sockets.add(socket);
    const server = socket.connectToServer();
    socket.onMessage((message) => void (network.down || server.send(message)));
    server.onMessage((message) => void (network.down || socket.send(message)));
    socket.onClose(() => {
      sockets.delete(socket);
      void server.close({ code: 1001 });
    });
  });

  try {
    await Promise.all([signUpViaUi(a, owner), signUpViaUi(b, friend)]);
    for (const user of [owner, friend]) createdIds.push((await findUserIdByEmail(admin, user.email))!);
    await acceptFriendshipBetween(admin, createdIds[0]!, createdIds[1]!);

    // Projeto salvo e convite.
    const title = `Dupla ${owner.username}`;
    await a.goto("/projetos");
    await a.getByRole("button", { name: "Novo projeto" }).first().click();
    await a.getByRole("button", { name: "HTML / CSS / JS" }).click();
    await a.getByPlaceholder("Título do projeto (ex.: Calculadora de IMC)").fill(title);
    await a.getByRole("button", { name: "Salvar projeto" }).click();
    await a.getByRole("button", { name: /^Colaborar/ }).click();
    const manage = a.getByRole("dialog", { name: /Colaboração em tempo real/ });
    await manage.getByRole("button", { name: "Convidar", exact: true }).click();
    await expect(manage.getByText("Convite pendente")).toBeVisible();
    await expectNoSeriousA11yViolations(a);
    await manage.getByRole("button", { name: "Fechar gerenciamento de colaboradores" }).click();

    await b.goto("/projetos");
    await b.getByRole("button", { name: "Aceitar", exact: true }).first().click();
    await b.getByRole("button", { name: "Abrir no Estúdio" }).click();
    for (const page of [a, b]) await expect(page.getByLabel("2 pessoa(s) na sessão")).toBeVisible();

    // Edição ao mesmo tempo: as duas partes chegam nas duas telas, iguais.
    await Promise.all([typeAtEnd(a, "\n<p>texto da dona</p>"), typeAtEnd(b, "\n<p>texto da colega</p>")]);
    await expect.poll(() => text(a)).toContain("texto da colega");
    await expect.poll(async () => (await text(a)) === (await text(b))).toBe(true);

    // Queda: a colega continua escrevendo, inclusive antes de o app notar, e nada se perde.
    network.down = true;
    await typeAtEnd(b, "\n<p>antes de notar a queda</p>");
    await contextB.setOffline(true);
    await typeAtEnd(b, "\n<p>escrito sem rede</p>");
    await typeAtEnd(a, "\n<p>escrito enquanto ela estava fora</p>");
    // O editor é o mesmo: a queda não tira o cursor do lugar.
    await expect(editor(b)).toBeFocused();
    network.cut();
    await expect(b.getByText("Reconectando...")).toBeVisible({ timeout: 30_000 });

    // Sair agora perderia o trecho: o app avisa.
    await b.getByRole("button", { name: "Fechar", exact: true }).first().click();
    const leave = b.getByRole("alertdialog", { name: "O que você escreveu só existe aqui" });
    await expect(leave).toBeVisible();
    await expectNoSeriousA11yViolations(b);
    await leave.getByRole("button", { name: "Continuar aqui" }).click();

    network.down = false;
    await contextB.setOffline(false);
    await expect.poll(() => text(a), { timeout: 45_000 }).toContain("escrito sem rede");
    await expect.poll(() => text(b), { timeout: 45_000 }).toContain("enquanto ela estava fora");
    await expect.poll(async () => (await text(a)) === (await text(b))).toBe(true);
    for (const line of ["texto da dona", "texto da colega", "antes de notar", "sem rede", "Hello"]) {
      expect((await text(a)).split(line), line).toHaveLength(2);
    }

    // Arquivo novo da dona aparece para a colega, e as duas escrevem nele.
    await a.getByRole("button", { name: "Novo arquivo", exact: true }).click();
    await a.getByLabel(/Novo arquivo \(ex/).fill("notas.js");
    await a.keyboard.press("Enter");
    await expect(b.getByRole("button", { name: /notas\.js/ }).first()).toBeVisible();
    await b.getByRole("button", { name: /notas\.js/ }).first().click();
    await typeAtEnd(b, "const nota = 10;");
    await expect.poll(() => text(a)).toContain("const nota = 10;");

    // O banco guarda o resultado, sem repetir nem apagar arquivo.
    const saved = () =>
      admin
        .from("sandbox_projects")
        .select("files")
        .eq("user_id", createdIds[0]!)
        .single()
        .then(({ data }) => data!.files as Record<string, string>);
    await expect.poll(async () => (await saved())["notas.js"], { timeout: 15_000 }).toBe("const nota = 10;");
    expect((await saved())["script.js"]).toBe('console.log("Hello, World!");');
    expect((await saved())["index.html"]).toContain("escrito sem rede");
    const projectId = () =>
      admin
        .from("sandbox_projects")
        .select("id")
        .eq("user_id", createdIds[0]!)
        .single()
        .then(({ data }) => data!.id as string);

    // A dona renomeia o arquivo em que a colega está: o texto vai junto e o nome velho some.
    await a.getByRole("button", { name: /^·?\s*notas\.js/ }).first().click({ button: "right" });
    await a.getByRole("menuitem", { name: "Renomear" }).click();
    await a.getByRole("textbox", { name: "Renomear notas.js" }).fill("anotacoes.js");
    await a.keyboard.press("Enter");
    await expect(b.getByRole("button", { name: /anotacoes\.js/ }).first()).toBeVisible();
    await expect(b.getByRole("button", { name: /notas\.js/ })).toHaveCount(0);
    await b.getByRole("button", { name: /anotacoes\.js/ }).first().click();
    await typeAtEnd(b, " // depois");
    await expect.poll(async () => (await saved())["anotacoes.js"], { timeout: 15_000 }).toBe(
      "const nota = 10; // depois",
    );
    expect(Object.keys(await saved()).sort()).toEqual(["anotacoes.js", "index.html", "script.js", "styles.css"]);

    // Um cliente modificado da colega entra na sala e vai ignorar o aviso de remoção.
    const { url, anonKey } = resolveLocalSupabaseEnv();
    const spy = createClient(url, anonKey, { auth: { persistSession: false } });
    await spy.auth.signInWithPassword({ email: friend.email, password: friend.password });
    await spy.realtime.setAuth();
    const { data: topic } = await spy.rpc("get_project_collab_topic", { p_project_id: await projectId() });
    const heard: string[] = [];
    await new Promise<void>((resolve) => {
      spy
        .channel(topic as string, { config: { private: true } })
        .on("broadcast", { event: "yjs:update" }, () => heard.push("yjs:update"))
        .on("broadcast", { event: "yjs:sync-step2" }, () => heard.push("yjs:sync-step2"))
        .subscribe((status) => void (status === "SUBSCRIBED" && resolve()));
    });
    await typeAtEnd(a, "\n// ainda juntas");
    await expect.poll(() => heard.length).toBeGreaterThan(0);

    // Remoção no meio da sessão: ela para de receber e não abre mais o projeto.
    // Há outra pessoa convidada, então a sessão da dona continua aberta depois da remoção.
    const third = makeUniqueUser("terceira");
    const { data: created } = await admin.auth.admin.createUser({
      email: third.email,
      password: third.password,
      email_confirm: true,
      user_metadata: { username: third.username, full_name: third.fullName },
    });
    createdIds.push(created.user!.id);
    await acceptFriendshipBetween(admin, createdIds[0]!, created.user!.id);
    await a.getByRole("button", { name: /^Colaborar/ }).click();
    await manage.getByRole("button", { name: "Convidar", exact: true }).click();
    await expect(manage.getByText("Convite pendente")).toBeVisible();
    await manage
      .getByRole("listitem")
      .filter({ hasText: friend.username })
      .getByRole("button", { name: "Remover", exact: true })
      .click();
    await expect(manage.getByRole("button", { name: "Remover", exact: true })).toHaveCount(1);
    await manage.getByRole("button", { name: "Fechar gerenciamento de colaboradores" }).click();
    // Quem ficou continua conectado, na sala nova.
    await expect(a.getByText("Ao vivo")).toBeVisible();
    heard.length = 0;
    await typeAtEnd(a, "\n// segredo depois da remoção");
    await b.waitForTimeout(3_000);
    expect(heard).toEqual([]);
    await expect(b.getByText("segredo depois da remoção")).toHaveCount(0);
    await b.goto("/projetos");
    await expect(b.getByRole("heading", { name: "Projetos", exact: true }).first()).toBeVisible();
    await expect(b.getByText(title)).toHaveCount(0);
  } finally {
    await cleanupUsersByIds(admin, createdIds);
    await contextA.close();
    await contextB.close();
  }
});

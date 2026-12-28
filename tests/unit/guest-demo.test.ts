import { describe, expect, it } from "vitest";
import {
  countScoreboardTeams,
  DEMO_EXAMPLES,
  findDemoExample,
} from "@/modules/demo/demo-examples";
import {
  clearGuestDraft,
  findLatestGuestDraft,
  GUEST_DRAFT_TTL_MS,
  guestDraftKey,
  guestDraftToProjectInput,
  isDraftUnchanged,
  readGuestDraft,
  writeGuestDraft,
} from "@/modules/demo/guest-draft";
import { getDefaultActiveTab } from "@/modules/sandbox/sandbox-files";
import { validateProjectFilesMap } from "@/modules/sandbox/sandbox-files-config";
import { createSandboxProjectSchema } from "@/modules/sandbox/sandbox-project-service";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const LOCALES = ["pt-BR", "en"] as const;

describe("exemplos da demonstração", () => {
  it.each(DEMO_EXAMPLES.flatMap((example) => LOCALES.map((locale) => ({ example, locale }))))(
    "$example.id ($locale) cabe no Estúdio e começa com o objetivo em aberto",
    ({ example, locale }) => {
      const files = example.files[locale];
      expect(validateProjectFilesMap(files).valid).toBe(true);
      expect(example.entryFile).toBe(getDefaultActiveTab(example.language));
      expect(files[example.entryFile]).toBeTruthy();
      expect(example.isGoalReached({ files, output: "" })).toBe(false);
    },
  );

  it("placar: conta times e ignora comentários", () => {
    const web = findDemoExample("web")!;
    const html = web.files["pt-BR"]["index.html"]!;
    expect(countScoreboardTeams(html)).toBe(2);
    expect(countScoreboardTeams(`${html}<!-- <section class="team"></section> -->`)).toBe(2);
    const files = { "index.html": html.replace("</main>", '<section class="team"></section></main>') };
    expect(web.isGoalReached({ files, output: "" })).toBe(true);
  });

  it("média: aceita 8.5 e recusa o valor inicial", () => {
    const js = findDemoExample("javascript")!;
    const files = js.files["pt-BR"];
    expect(js.isGoalReached({ files, output: "Média: 8" })).toBe(false);
    expect(js.isGoalReached({ files, output: "Média: 18.55" })).toBe(false);
    expect(js.isGoalReached({ files, output: "Média: 8.5" })).toBe(true);
  });

  it("iniciais: cada idioma tem a própria resposta", () => {
    const python = findDemoExample("python")!;
    expect(python.isGoalReached({ files: python.files["pt-BR"], output: "4\n" })).toBe(true);
    expect(python.isGoalReached({ files: python.files.en, output: "4\n" })).toBe(false);
    expect(python.isGoalReached({ files: python.files.en, output: "6\n" })).toBe(true);
  });

  it("livros: exige a ordem decrescente", () => {
    const sql = findDemoExample("sql")!;
    const files = sql.files["pt-BR"];
    const rows = ["Dom Casmurro | 12", "O Cortiço | 5", "Torto Arado | 19"];
    const header = "titulo | emprestimos";
    expect(sql.isGoalReached({ files, output: [header, ...rows].join("\n") })).toBe(false);
    expect(
      sql.isGoalReached({ files, output: [header, rows[2], rows[0], rows[1]].join("\n") }),
    ).toBe(true);
  });
});

describe("rascunho do visitante", () => {
  const example = findDemoExample("javascript")!;
  const files = { "script.js": "console.log(1)" };
  const base = {
    exampleId: "javascript",
    locale: "pt-BR",
    files,
    importRequested: true,
  } as const;

  it("grava, lê e apaga", () => {
    const storage = memoryStorage();
    expect(writeGuestDraft(base, storage, 10)).toBe(true);
    expect(readGuestDraft("javascript", storage, 20)).toMatchObject({ ...base, updatedAt: 10 });
    clearGuestDraft("javascript", storage);
    expect(readGuestDraft("javascript", storage, 20)).toBeNull();
  });

  it("descarta rascunho vencido, adulterado ou com arquivo desconhecido", () => {
    const expired = memoryStorage();
    writeGuestDraft(base, expired, 0);
    expect(readGuestDraft("javascript", expired, GUEST_DRAFT_TTL_MS + 1)).toBeNull();
    expect(expired.data.size).toBe(0);

    const other = JSON.stringify({ v: 1, ...base, files: { "../x.js": "" }, updatedAt: 0 });
    expect(readGuestDraft("javascript", memoryStorage({ [guestDraftKey("javascript")]: other }), 1)).toBeNull();
    expect(readGuestDraft("javascript", memoryStorage({ [guestDraftKey("javascript")]: "{" }), 1)).toBeNull();
  });

  it("guarda um rascunho por exemplo e acha o mais recente", () => {
    const storage = memoryStorage();
    writeGuestDraft(base, storage, 10);
    const python = findDemoExample("python")!;
    writeGuestDraft(
      { exampleId: "python", locale: "pt-BR", files: { "main.py": "print(1)" }, importRequested: false },
      storage,
      20,
    );
    expect(python.id).toBe(findLatestGuestDraft({}, storage, 30)?.exampleId);
    expect(findLatestGuestDraft({ onlyRequested: true }, storage, 30)?.exampleId).toBe("javascript");
    expect(readGuestDraft("javascript", storage, 30)?.files).toEqual(files);
  });

  it("avisa quando o navegador recusa a gravação", () => {
    const storage = {
      ...memoryStorage(),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(writeGuestDraft(base, storage)).toBe(false);
  });

  it("sabe se o código ainda é o original", () => {
    expect(isDraftUnchanged(example, "pt-BR", example.files["pt-BR"])).toBe(true);
    expect(isDraftUnchanged(example, "pt-BR", files)).toBe(false);
  });

  it.each(DEMO_EXAMPLES.map((item) => item.id))("%s vira um projeto privado válido", (id) => {
    const input = guestDraftToProjectInput({
      v: 1,
      exampleId: id,
      locale: "en",
      files: findDemoExample(id)!.files.en,
      updatedAt: 0,
      importRequested: true,
    });
    expect(input.visibility).toBe("private");
    expect(createSandboxProjectSchema.safeParse(input).success).toBe(true);
  });
});

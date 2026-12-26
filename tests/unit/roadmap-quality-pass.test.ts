import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  parseFencedCode,
  splitInlineFormat,
} from "@/components/messaging/workspace/inline-format";
import { normalizeFenceLanguage } from "@/components/messaging/workspace/inline-format";
import {
  draftStorageKey,
  readDraft,
  writeDraft,
} from "@/components/messaging/workspace/use-conversation-draft";
import { isNewerVersion } from "@/lib/app-updater";
import type { AppAnnouncementRow } from "@/lib/supabase/database.types";
import { pickStuckLessons } from "@/modules/roadmap/practice";
import {
  filterAnnouncementsForPlatform,
  sortDiscussion,
} from "@/modules/roadmap/roadmap-service";
import { shouldShowWhatsNew } from "@/modules/roadmap/whats-new";

describe("splitInlineFormat", () => {
  it("separa código, negrito, itálico e riscado", () => {
    expect(splitInlineFormat("use `map` e **não** *esqueça* ~~isso~~")).toEqual([
      { text: "use " },
      { text: "map", format: "code" },
      { text: " e " },
      { text: "não", format: "bold" },
      { text: " " },
      { text: "esqueça", format: "italic" },
      { text: " " },
      { text: "isso", format: "strike" },
    ]);
  });

  it("não formata dentro de código nem quebra snake_case", () => {
    expect(splitInlineFormat("`**x**`")).toEqual([{ text: "**x**", format: "code" }]);
    expect(splitInlineFormat("minha_variavel_longa")).toEqual([
      { text: "minha_variavel_longa" },
    ]);
  });

  it("mantém asteriscos soltos e expressões matemáticas", () => {
    expect(splitInlineFormat("2 * 3 * 4")).toEqual([{ text: "2 * 3 * 4" }]);
    expect(splitInlineFormat("")).toEqual([{ text: "" }]);
  });
});

describe("parseFencedCode", () => {
  it("reconhece mensagem inteira em cerca com linguagem", () => {
    expect(parseFencedCode("```js\nconst a = 1;\n```")).toEqual({
      language: "js",
      code: "const a = 1;",
    });
  });

  it("ignora cerca vazia ou texto fora da cerca", () => {
    expect(parseFencedCode("```\n\n```")).toBeNull();
    expect(parseFencedCode("olha:\n```js\nx\n```")).toBeNull();
  });
});

describe("normalizeFenceLanguage", () => {
  it("expande apelidos e usa plaintext quando vazio", () => {
    expect(normalizeFenceLanguage("js")).toBe("javascript");
    expect(normalizeFenceLanguage(" PY ")).toBe("python");
    expect(normalizeFenceLanguage("")).toBe("plaintext");
    expect(normalizeFenceLanguage("rust")).toBe("rust");
  });
});

describe("rascunhos por conversa", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("grava, lê e remove quando o texto fica vazio", () => {
    writeDraft("u1", "c1", "olá");
    expect(readDraft("u1", "c1")).toBe("olá");
    expect(readDraft("u1", "c2")).toBe("");
    writeDraft("u1", "c1", "   ");
    expect(store.has(draftStorageKey("u1", "c1"))).toBe(false);
  });

  it("limita o tamanho do rascunho", () => {
    writeDraft("u1", "c1", "x".repeat(5000));
    expect(readDraft("u1", "c1")).toHaveLength(4000);
  });
});

describe("pickStuckLessons", () => {
  const lesson = (id: string, status: "in_progress" | "completed", attempts: number, last: string) => ({
    lesson: { id, slug: id, title: id, language: "javascript" },
    progress: { attempts_count: attempts, last_attempt_at: last },
    status,
  });

  it("lista só tentativas não concluídas, mais recentes primeiro", () => {
    const result = pickStuckLessons(
      [
        {
          track: { title: "JS" },
          lessons: [
            lesson("a", "in_progress", 2, "2026-12-01T10:00:00Z"),
            lesson("b", "completed", 5, "2026-12-05T10:00:00Z"),
            lesson("c", "in_progress", 1, "2026-12-03T10:00:00Z"),
            lesson("d", "in_progress", 0, "2026-12-04T10:00:00Z"),
          ],
        },
      ],
      3,
    );
    expect(result.map((item) => item.id)).toEqual(["c", "a"]);
    expect(result[0]?.trackTitle).toBe("JS");
  });
});

describe("sortDiscussion", () => {
  it("ordena por votos e desempata pela mais antiga", () => {
    const sorted = sortDiscussion([
      { id: "1", votes: 0, created_at: "2026-12-01" },
      { id: "2", votes: 3, created_at: "2026-12-03" },
      { id: "3", votes: 3, created_at: "2026-12-02" },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["3", "2", "1"]);
  });
});

describe("filterAnnouncementsForPlatform", () => {
  const row = (id: string, platforms: AppAnnouncementRow["platforms"]) =>
    ({ id, platforms }) as AppAnnouncementRow;

  it("filtra por plataforma e remove dispensados", () => {
    const rows = [row("a", ["web"]), row("b", ["android"]), row("c", ["web", "desktop"])];
    expect(
      filterAnnouncementsForPlatform(rows, "web", new Set(["c"])).map((item) => item.id),
    ).toEqual(["a"]);
  });
});

describe("shouldShowWhatsNew", () => {
  it("só marca na primeira visita e mostra depois de atualizar", () => {
    expect(shouldShowWhatsNew(null, "0.1.45", isNewerVersion)).toBe("mark");
    expect(shouldShowWhatsNew("0.1.44", "0.1.45", isNewerVersion)).toBe("show");
    expect(shouldShowWhatsNew("0.1.45", "0.1.45", isNewerVersion)).toBe("skip");
  });
});

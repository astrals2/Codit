import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `document` mínimo: o título e quem observa as trocas dele. */
function stubDocument(title: string) {
  let onChange: () => void = () => {};
  let current = title;
  const page = {
    head: {},
    get title() {
      return current.trim();
    },
    set title(next: string) {
      current = next;
    },
  };
  vi.stubGlobal("document", page);
  vi.stubGlobal(
    "MutationObserver",
    class {
      constructor(callback: () => void) {
        onChange = callback;
      }
      observe() {}
      disconnect() {
        onChange = () => {};
      }
    },
  );
  return {
    page,
    /** O Next reescreve o título a cada rota. */
    navigate(next: string) {
      page.title = next;
      onChange();
    },
  };
}

describe("aviso no título da aba", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("acompanha a contagem e devolve o título original", async () => {
    const { page } = stubDocument("Trilhas | Codit");
    const { setTitleBadge } = await import("@/lib/title-badge");
    setTitleBadge("(2)");
    expect(page.title).toBe("(2) Trilhas | Codit");
    setTitleBadge("(3)");
    expect(page.title).toBe("(3) Trilhas | Codit");
    setTitleBadge(null);
    expect(page.title).toBe("Trilhas | Codit");
  });

  it("continua no lugar quando a pessoa muda de tela", async () => {
    const { page, navigate } = stubDocument("Trilhas | Codit");
    const { setTitleBadge } = await import("@/lib/title-badge");
    setTitleBadge("Ana está ligando ·");
    navigate("Mensagens | Codit");
    expect(page.title).toBe("Ana está ligando · Mensagens | Codit");
    setTitleBadge(null);
    expect(page.title).toBe("Mensagens | Codit");
    navigate("Projetos | Codit");
    expect(page.title).toBe("Projetos | Codit");
  });
});

import { describe, expect, it } from "vitest";
import { countNewAtEnd } from "@/components/messaging/workspace/use-chat-scroll";

describe("countNewAtEnd", () => {
  const known = new Set(["b", "c"]);

  it("conta só o que entrou no fim da conversa", () => {
    expect(countNewAtEnd(known, ["b", "c", "d", "e"])).toBe(2);
  });

  it("não conta o histórico carregado no topo nem uma mensagem apagada", () => {
    expect(countNewAtEnd(known, ["a", "b", "c"])).toBe(0);
    expect(countNewAtEnd(known, ["b"])).toBe(0);
  });

  it("trata a primeira carga como tudo novo", () => {
    expect(countNewAtEnd(new Set(), ["a", "b"])).toBe(2);
    expect(countNewAtEnd(new Set(), [])).toBe(0);
  });
});

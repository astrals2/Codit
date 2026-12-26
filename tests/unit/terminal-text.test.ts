import { describe, expect, it } from "vitest";
import { stripTerminalCodes } from "@/modules/sandbox/terminal-text";

describe("stripTerminalCodes", () => {
  it("tira cores, cursor e limpeza de tela, e mantém o texto", () => {
    expect(
      stripTerminalCodes(
        "\u001b[1;31;43mErro\u001b[m [0m] \u001b[2J\u001b[Hfim\u001bc",
      ),
    ).toBe("Erro [0m] fim");
  });
});

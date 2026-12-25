import { describe, expect, it, vi } from "vitest";
import { handleBackButton } from "@/lib/native-back-button";

function actions(hasDialog: boolean) {
  return {
    closeTopDialog: vi.fn(() => hasDialog),
    goBack: vi.fn(),
    minimize: vi.fn(),
  };
}

describe("botão Voltar do Android", () => {
  it("fecha primeiro o que está aberto por cima da tela", () => {
    const app = actions(true);
    handleBackButton(true, app);
    expect(app.goBack).not.toHaveBeenCalled();
    expect(app.minimize).not.toHaveBeenCalled();
  });

  it("volta uma tela quando há para onde voltar", () => {
    const app = actions(false);
    handleBackButton(true, app);
    expect(app.goBack).toHaveBeenCalledTimes(1);
    expect(app.minimize).not.toHaveBeenCalled();
  });

  it("na primeira tela, sai do app sem encerrá-lo", () => {
    const app = actions(false);
    handleBackButton(false, app);
    expect(app.minimize).toHaveBeenCalledTimes(1);
    expect(app.goBack).not.toHaveBeenCalled();
  });
});

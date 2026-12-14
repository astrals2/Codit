import { describe, expect, it } from "vitest";
import { mapSupabaseDatabaseError } from "@/lib/supabase/errors";

describe("mapSupabaseDatabaseError com P0001", () => {
  it("mostra a explicação escrita pelo banco", () => {
    const message =
      "Muitas lições concluídas em pouco tempo. Espere alguns minutos e envie de novo.";

    expect(mapSupabaseDatabaseError({ code: "P0001", message })).toBe(message);
  });

  it("não expõe códigos internos", () => {
    expect(
      mapSupabaseDatabaseError({ code: "P0001", message: "COLLAB_LIMIT_EXCEEDED" }),
    ).toContain("regra de segurança do banco");
  });
});

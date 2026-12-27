import { describe, expect, it } from "vitest";
import { DEMO_EXAMPLES } from "@/modules/demo/demo-examples";
import { tintCode } from "@/modules/demo/tint-code";

describe("tintCode", () => {
  it("nunca perde nem troca caracteres dos exemplos", () => {
    for (const example of DEMO_EXAMPLES) {
      for (const files of Object.values(example.files)) {
        for (const [path, code] of Object.entries(files)) {
          expect(tintCode(code, path).map((token) => token.text).join("")).toBe(code);
        }
      }
    }
  });

  it("separa marcação, atributo, texto e palavra-chave", () => {
    const html = tintCode('<h2 class="time">Casa</h2>', "index.html");
    expect(html.find((token) => token.text === "<h2")?.kind).toBe("tag");
    expect(html.find((token) => token.text === "class")?.kind).toBe("name");
    expect(html.find((token) => token.text === '"time"')?.kind).toBe("string");
    expect(html.find((token) => token.text === "Casa")?.kind).toBe("plain");
    expect(tintCode("const a = 1;", "a.js")[0]).toEqual({ kind: "keyword", text: "const" });
  });
});

import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  getFileText,
  isDocReady,
  mergeThreeWay,
  readDocFiles,
  readSeedId,
  seedDoc,
  writeDocFiles,
  writeText,
} from "@/modules/sandbox/collab/collab-files";

const project = { "file:a.js": "const a = 1;", "file:vazio.css": "" };

describe("arquivos da sessão colaborativa", () => {
  it("a mesma semente nas duas pontas não duplica o texto", () => {
    const [a, b] = [new Y.Doc(), new Y.Doc()];
    seedDoc(a, project);
    seedDoc(b, { "file:vazio.css": "", "file:a.js": "const a = 1;" });
    getFileText(b, "a.js").insert(12, " // b");
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(readDocFiles(a, [])).toEqual({ "a.js": "const a = 1; // b", "vazio.css": "" });
    expect(readDocFiles(b, [])).toEqual(readDocFiles(a, []));
    expect(isDocReady(a)).toBe(true);
  });

  it("conteúdos diferentes geram sementes diferentes", () => {
    const ids = [
      { "file:a": "bc" },
      { "file:ab": "c" },
      { "file:a": "bc", "file:b": "" },
      {},
    ].map((values) => {
      const doc = new Y.Doc();
      seedDoc(doc, values as Record<string, string>);
      return readSeedId(doc);
    });
    expect(new Set(ids).size).toBe(4);
  });

  it("escreve só o trecho que mudou e não corta emoji", () => {
    const doc = new Y.Doc();
    const text = doc.getText("t");
    text.insert(0, "um 😀 dois");
    const deltas: unknown[] = [];
    text.observe((event) => deltas.push(event.delta));
    writeText(text, "um 😁 dois");
    expect(text.toString()).toBe("um 😁 dois");
    expect(deltas).toEqual([[{ retain: 3 }, { delete: 2 }, { insert: "😁" }]]);
    writeText(text, "aaa");
    writeText(text, "aa");
    expect(text.toString()).toBe("aa");
  });

  it("cria, renomeia e remove arquivos só para quem pode mudar a lista", () => {
    const doc = new Y.Doc();
    seedDoc(doc, project);
    writeDocFiles(doc, { "novo.js": "const a = 1;" }, { canChangeList: false });
    expect(Object.keys(readDocFiles(doc, []))).toEqual(["a.js", "vazio.css"]);
    writeDocFiles(doc, { "novo.js": "const a = 1;" }, { canChangeList: true });
    expect(readDocFiles(doc, [])).toEqual({ "novo.js": "const a = 1;" });
    writeDocFiles(doc, { "a.js": "de volta" }, { canChangeList: true });
    expect(readDocFiles(doc, [])).toEqual({ "a.js": "de volta" });
  });

  it.each([
    ["só eu mudei", "a\nb", "a\nb\nc", "a\nb", "a\nb\nc"],
    ["só a outra pessoa mudou", "a\nb", "a\nb", "x\nb", "x\nb"],
    ["lugares diferentes", "a\nb\nc", "a\nb\nc\nmeu", "dela\na\nb\nc", "dela\na\nb\nc\nmeu"],
    ["apaguei uma linha que ela manteve", "a\nb\nc", "a\nc", "a\nb\nc\nd", "a\nc\nd"],
    ["mesma linha: ficam as duas", "a\nb", "a\nmeu", "a\ndela", "a\nmeu\ndela"],
    ["ela já tinha recebido a minha linha", "a", "a\nmeu", "a\nmeu\ndela", "a\nmeu\ndela"],
    ["base vazia", "", "meu", "dela", "meu\ndela"],
    ["apaguei tudo e ela escreveu", "a", "", "a\ndela", "dela"],
  ])("junta edições: %s", (_name, base, mine, theirs, expected) => {
    expect(mergeThreeWay(base, mine, theirs)).toBe(expected);
  });
});

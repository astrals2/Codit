import ts from "typescript";
import { describe, expect, it } from "vitest";
import { PT_BR_DICTIONARY } from "@/modules/i18n/dictionaries/pt-br";

/**
 * Pega `{item.label}` quando `label` é chave do dicionário e faltou o `t()`:
 * o tipo é texto, então o compilador aceita e a chave crua vai para a tela.
 */
const VISIBLE_ATTRIBUTES = new Set([
  "alt",
  "aria-label",
  "description",
  "heading",
  "hint",
  "label",
  "message",
  "placeholder",
  "title",
]);
const keys = new Set<string>(Object.keys(PT_BR_DICTIONARY));

function isKeyType(type: ts.Type): boolean {
  const parts = type.isUnion() ? type.types : [type];
  return parts.some((part) => part.isStringLiteral() && part.value.includes(".") && keys.has(part.value));
}

describe("chaves de tradução na tela", () => {
  it("nenhuma é mostrada sem passar por t()", { timeout: 120_000 }, () => {
    const config = ts.parseJsonConfigFileContent(
      ts.readConfigFile("tsconfig.json", ts.sys.readFile).config,
      ts.sys,
      ".",
    );
    const program = ts.createProgram(config.fileNames, { ...config.options, noEmit: true });
    const checker = program.getTypeChecker();
    const found: string[] = [];
    let checked = 0;

    for (const file of program.getSourceFiles()) {
      if (!/(^|\/)src\/.*\.tsx$/.test(file.fileName)) continue;
      const visit = (node: ts.Node): void => {
        if (ts.isJsxExpression(node) && node.expression) {
          const attribute = ts.isJsxAttribute(node.parent) ? node.parent.name.getText() : null;
          if (attribute === null || VISIBLE_ATTRIBUTES.has(attribute)) {
            checked += 1;
            // Componente que pede uma chave (e traduz por dentro) está certo.
            const wanted = attribute ? checker.getContextualType(node.expression) : undefined;
            if (isKeyType(checker.getTypeAtLocation(node.expression)) && !(wanted && isKeyType(wanted))) {
              const { line } = file.getLineAndCharacterOfPosition(node.getStart());
              found.push(`${file.fileName}:${line + 1} ${node.getText()}`);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }

    expect(checked).toBeGreaterThan(3000);
    expect(found).toEqual([]);
  });
});

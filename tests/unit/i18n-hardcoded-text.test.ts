import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Catraca de tradução: conta textos com acento, ou com palavras comuns do
 * português, escritos direto nas telas.
 * O número só pode cair. Traduziu mais uma tela? Baixe o limite.
 * Texto novo vai para os dicionários (`pt-br.ts` e `en.ts`).
 */
const MAX_HARDCODED = 236;

/** Palavras sem acento que só aparecem em texto português. */
const PORTUGUESE_WORDS =
  /(^|\s)(de|do|da|dos|das|para|com|sem|em|um|uma|seu|sua|ou|na|ao|por|mais|ver|abrir|abrindo|fechar|salvar|salvando|parar|testar|enviar|enviando|voltar|sair|saindo|entrar|editar|excluir|excluindo|criar|criando|novo|nova|buscar|buscando|carregando|conectando|conectar|atualizar|atualizando|executar|executando|mostrar|ocultar|desafixar|microfone|teste|tudo|nenhum|nenhuma|ainda|agora|hoje|copiar|copiado|baixar|remover|removendo|adicionar|cancelar|confirmar|continuar|permitir|aplicar|todos|todas)(\s|$|[.,:!?…])/i;

function isPortuguese(text: string): boolean {
  if (/[ãõçáéíóúâêôà]/i.test(text)) return true;
  // Classes do Tailwind, chaves de dicionário e caminhos não são texto.
  return !/[[\]{}=_/]|--/.test(text) && PORTUGUESE_WORDS.test(text.trim());
}

/** Páginas legais existem só em português, de propósito. */
const LEGAL_PAGES = new Set(["src/app/privacidade/page.tsx", "src/app/termos/page.tsx"]);

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return entry.name.endsWith(".tsx") ? [full] : [];
  });
}

function countHardcoded(file: string): number {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX,
  );
  let count = 0;
  const visit = (node: ts.Node): void => {
    const isText =
      ts.isJsxText(node) ||
      ts.isStringLiteralLike(node) ||
      node.kind === ts.SyntaxKind.TemplateHead ||
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail;
    if (isText && isPortuguese((node as ts.LiteralLikeNode).text)) count += 1;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

describe("textos fixos nas telas", () => {
  it("não aumentam", () => {
    const counts = ["src/components", "src/app"]
      .flatMap(listFiles)
      .filter((file) => !LEGAL_PAGES.has(file.split(path.sep).join("/")))
      .map((file) => ({ file, count: countHardcoded(file) }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count);
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    const worst = counts.slice(0, 5).map((item) => `${item.count} ${item.file}`);
    expect(total, `Onde mais há texto fixo:\n${worst.join("\n")}`).toBeLessThanOrEqual(MAX_HARDCODED);
  });
});

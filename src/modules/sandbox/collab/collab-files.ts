import * as Y from "yjs";
import { computeLineDiff } from "@/modules/sandbox/sandbox-diff";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

export const FILE_KEY_PREFIX = "file:";

const metaOf = (doc: Y.Doc) => doc.getMap<unknown>("meta");
const pathsOf = (doc: Y.Doc) => doc.getMap<true>("paths");

export function getFileText(doc: Y.Doc, path: string): Y.Text {
  return doc.getText(`${FILE_KEY_PREFIX}${path}`);
}

/** O documento só vale depois da semente: antes disso, vazio não quer dizer "sem código". */
export function isDocReady(doc: Y.Doc): boolean {
  return metaOf(doc).get("seeded") === true;
}

/** Identifica de qual semente o documento nasceu; duas origens não podem ser somadas. */
export function readSeedId(doc: Y.Doc): number | null {
  const seed = metaOf(doc).get("seed");
  return typeof seed === "number" ? seed : null;
}

function hashSeed(values: readonly (readonly [string, string])[]): number {
  let hash = 0x811c9dc5;
  for (const part of values.flat()) {
    for (let i = 0; i < part.length; i += 1) {
      hash = Math.imul(hash ^ part.charCodeAt(i), 0x01000193);
    }
    // Separador: "ab"+"c" não pode dar o mesmo que "a"+"bc".
    hash = Math.imul(hash ^ 0x10000, 0x01000193);
  }
  return hash >>> 0 || 1;
}

/**
 * Preenche o documento vazio. A mesma semente gera sempre as mesmas operações:
 * se duas pessoas semearem o mesmo conteúdo, juntar os documentos não duplica nada.
 */
export function seedDoc(doc: Y.Doc, values: Record<string, string>, origin?: unknown): void {
  const entries = Object.entries(values).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const draft = new Y.Doc();
  draft.clientID = hashSeed(entries);
  draft.transact(() => {
    for (const [key, text] of entries) {
      if (text) draft.getText(key).insert(0, text);
      if (key.startsWith(FILE_KEY_PREFIX)) {
        pathsOf(draft).set(key.slice(FILE_KEY_PREFIX.length), true);
      }
    }
    metaOf(draft).set("seed", draft.clientID);
    // Por último: quem recebe só vê "pronto" com o resto já aplicado.
    metaOf(draft).set("seeded", true);
  });
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(draft), origin);
  draft.destroy();
}

/** Sessões de versões antigas não têm a lista de arquivos: vale a local. */
export function readDocPaths(doc: Y.Doc, fallback: readonly string[]): string[] {
  const paths = Array.from(pathsOf(doc).keys());
  return paths.length > 0 ? paths : [...fallback];
}

export function readDocFiles(doc: Y.Doc, fallback: readonly string[]): SandboxProjectFiles {
  const files: SandboxProjectFiles = {};
  for (const path of readDocPaths(doc, fallback)) {
    files[path] = getFileText(doc, path).toString();
  }
  return files;
}

export function readDocEntry(doc: Y.Doc): string | null {
  const entry = metaOf(doc).get("entry");
  return typeof entry === "string" ? entry : null;
}

export function writeDocEntry(doc: Y.Doc, entry: string): void {
  if (readDocEntry(doc) !== entry) metaOf(doc).set("entry", entry);
}

/** Troca só o trecho que mudou, para o cursor e a edição da outra pessoa ficarem no lugar. */
export function writeText(target: Y.Text, next: string): void {
  const current = target.toString();
  if (current === next) return;
  const shortest = Math.min(current.length, next.length);
  let start = 0;
  while (start < shortest && current[start] === next[start]) start += 1;
  let end = 0;
  while (
    end < shortest - start &&
    current[current.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end += 1;
  }
  // Não corta um emoji ao meio.
  if (start > 0 && /[\uD800-\uDBFF]/.test(current[start - 1]!)) start -= 1;
  if (end > 0 && /[\uDC00-\uDFFF]/.test(current[current.length - end]!)) end -= 1;

  const removed = current.length - end - start;
  const inserted = next.slice(start, next.length - end);
  const apply = () => {
    if (removed > 0) target.delete(start, removed);
    if (inserted) target.insert(start, inserted);
  };
  // Uma operação só: ninguém vê o texto pela metade.
  if (target.doc) target.doc.transact(apply);
  else apply();
}

/** Deixa o documento igual aos arquivos: cria, remove e altera só o que difere. */
export function writeDocFiles(
  doc: Y.Doc,
  files: SandboxProjectFiles,
  { canChangeList }: { canChangeList: boolean },
): void {
  const paths = pathsOf(doc);
  doc.transact(() => {
    for (const [path, text] of Object.entries(files)) {
      if (!paths.has(path)) {
        if (!canChangeList && paths.size > 0) continue;
        if (canChangeList) paths.set(path, true);
      }
      writeText(getFileText(doc, path), text);
    }
    if (!canChangeList) return;
    for (const path of Array.from(paths.keys())) {
      if (Object.hasOwn(files, path)) continue;
      paths.delete(path);
      const text = getFileText(doc, path);
      text.delete(0, text.length);
    }
  });
}

/** As linhas de `base` que continuam em `other`. */
export function keepSharedLines(base: string, other: string): string {
  return computeLineDiff(base, other)
    .filter((line) => line.type === "unchanged")
    .map((line) => line.content)
    .join("\n");
}

/**
 * Aplica em `theirs` o que mudou de `base` para `mine`, linha a linha.
 * Quando os dois mexeram na mesma linha, ficam as duas versões: nunca apaga
 * o que outra pessoa escreveu nem o que só existe aqui.
 */
export function mergeThreeWay(base: string, mine: string, theirs: string): string {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;

  const theirLines: string[] = [];
  const keptAt = new Map<number, number>();
  for (const line of computeLineDiff(base, theirs)) {
    if (line.type === "removed") continue;
    if (line.type === "unchanged") keptAt.set(line.oldLineNumber!, theirLines.length);
    theirLines.push(line.content);
  }

  // Linhas minhas que já chegaram a `theirs` por outro caminho: não repete.
  const alreadyThere = new Map<number, number>();
  for (const line of computeLineDiff(theirs, mine)) {
    if (line.type === "unchanged") alreadyThere.set(line.newLineNumber!, line.oldLineNumber!);
  }

  const removed = new Set<number>();
  const insertions = new Map<number, string[]>();
  let anchor = 0;
  for (const line of computeLineDiff(base, mine)) {
    if (line.type === "added") {
      const there = alreadyThere.get(line.newLineNumber!);
      if (there !== undefined) {
        anchor = Math.max(anchor, there);
        continue;
      }
      insertions.set(anchor, [...(insertions.get(anchor) ?? []), line.content]);
      continue;
    }
    const at = keptAt.get(line.oldLineNumber!);
    if (at === undefined) continue;
    anchor = at + 1;
    if (line.type === "removed") removed.add(at);
  }

  const merged: string[] = [];
  for (let at = 0; at <= theirLines.length; at += 1) {
    merged.push(...(insertions.get(at) ?? []));
    if (at < theirLines.length && !removed.has(at)) merged.push(theirLines[at]!);
  }
  return merged.join("\n");
}

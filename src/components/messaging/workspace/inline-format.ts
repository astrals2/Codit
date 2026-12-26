// Formatação leve nas mensagens, no estilo dos apps de chat:
// `código`, **negrito**, *itálico* ou _itálico_ e ~~riscado~~.
// Sem aninhamento e sem HTML: o resultado vira elementos React, nunca innerHTML.

export type InlineFormat = "code" | "bold" | "italic" | "strike";

export interface InlineSegment {
  text: string;
  format?: InlineFormat;
}

// Ordem importa: código primeiro (nada é formatado dentro dele), depois ** antes de *.
// Itálico com _ exige borda de palavra para não quebrar nomes_em_snake_case.
const INLINE_PATTERN =
  /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*)|(~~[^~\n]+?~~)|((?<![\w*])\*(?![\s*])[^*\n]+?(?<!\s)\*(?![\w*]))|((?<![\w_])_(?![\s_])[^_\n]+?(?<!\s)_(?![\w_]))/g;

export function splitInlineFormat(content: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let cursor = 0;
  for (const match of content.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    const raw = match[0];
    let format: InlineFormat;
    let inner: string;
    if (match[1]) {
      format = "code";
      inner = raw.slice(1, -1);
    } else if (match[2]) {
      format = "bold";
      inner = raw.slice(2, -2);
    } else if (match[3]) {
      format = "strike";
      inner = raw.slice(2, -2);
    } else {
      format = "italic";
      inner = raw.slice(1, -1);
    }
    if (!inner.trim()) {
      continue;
    }
    if (start > cursor) {
      segments.push({ text: content.slice(cursor, start) });
    }
    segments.push({ text: inner, format });
    cursor = start + raw.length;
  }
  if (cursor < content.length) {
    segments.push({ text: content.slice(cursor) });
  }
  return segments.length > 0 ? segments : [{ text: content }];
}

const FENCE_PATTERN = /^```([\w#+.-]*)[ \t]*\n([\s\S]*?)\n?```$/;

/** Mensagem inteira em cerca ``` vira mensagem de código (com linguagem opcional). */
export function parseFencedCode(
  content: string,
): { language: string; code: string } | null {
  const match = FENCE_PATTERN.exec(content.trim());
  if (!match) {
    return null;
  }
  const code = match[2] ?? "";
  if (!code.trim()) {
    return null;
  }
  return { language: (match[1] ?? "").toLowerCase(), code };
}

const FENCE_LANGUAGE_ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  sh: "bash",
  shell: "bash",
  "c++": "cpp",
  "c#": "csharp",
  cs: "csharp",
  rb: "ruby",
  md: "markdown",
};

export function normalizeFenceLanguage(language: string): string {
  const key = language.trim().toLowerCase();
  if (!key) {
    return "plaintext";
  }
  return (FENCE_LANGUAGE_ALIASES[key] ?? key).slice(0, 32);
}

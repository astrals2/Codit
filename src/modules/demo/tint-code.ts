/** Realce mínimo para trechos curtos fora do CodeMirror (home e ilustrações). */
export type TintKind = "keyword" | "string" | "comment" | "tag" | "name" | "number" | "plain";

export interface TintToken {
  kind: TintKind;
  text: string;
}

type Rule = readonly [TintKind, RegExp];

const SCRIPT_RULES: readonly Rule[] = [
  ["comment", /\/\/[^\n]*|\/\*[\s\S]*?\*\//],
  ["string", /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/],
  ["keyword", /\b(?:const|let|function|return|if|else|for|of|while|new|class|import|from|export)\b/],
  ["number", /\b\d+(?:\.\d+)?\b/],
];

const PYTHON_RULES: readonly Rule[] = [
  ["comment", /#[^\n]*/],
  ["string", /f?"(?:\\.|[^"\\\n])*"|f?'(?:\\.|[^'\\\n])*'/],
  ["keyword", /\b(?:def|return|if|elif|else|for|in|while|import|from|class|and|or|not|True|False|None)\b/],
  ["number", /\b\d+(?:\.\d+)?\b/],
];

const STYLE_RULES: readonly Rule[] = [
  ["comment", /\/\*[\s\S]*?\*\//],
  ["string", /"[^"\n]*"|#[0-9a-fA-F]{3,8}\b/],
  ["name", /[a-z-]+(?=\s*:)/],
  ["number", /\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|%|fr)?/],
];

const MARKUP_RULES: readonly Rule[] = [
  ["comment", /<!--[\s\S]*?-->|<![^>]*>/],
  ["tag", /<\/?[a-zA-Z][\w-]*|\/?>/],
  ["string", /"[^"\n]*"/],
  ["name", /\b[a-z-]+(?==")/],
];

function rulesFor(path: string): readonly Rule[] {
  if (path.endsWith(".html")) return MARKUP_RULES;
  if (path.endsWith(".css")) return STYLE_RULES;
  if (path.endsWith(".py")) return PYTHON_RULES;
  return SCRIPT_RULES;
}

export function tintCode(code: string, path: string): TintToken[] {
  const rules = rulesFor(path);
  const matcher = new RegExp(rules.map(([, pattern]) => `(${pattern.source})`).join("|"), "g");
  const tokens: TintToken[] = [];
  let cursor = 0;
  for (const match of code.matchAll(matcher)) {
    if (match.index > cursor) tokens.push({ kind: "plain", text: code.slice(cursor, match.index) });
    const ruleIndex = match.slice(1).findIndex((group) => group !== undefined);
    tokens.push({ kind: rules[ruleIndex]?.[0] ?? "plain", text: match[0] });
    cursor = match.index + match[0].length;
  }
  if (cursor < code.length) tokens.push({ kind: "plain", text: code.slice(cursor) });
  return tokens;
}

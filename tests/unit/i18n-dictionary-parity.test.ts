import { describe, expect, it } from "vitest";

import { EN_DICTIONARY } from "@/modules/i18n/dictionaries/en";
import { PT_BR_DICTIONARY } from "@/modules/i18n/dictionaries/pt-br";

const ptEntries = Object.entries(PT_BR_DICTIONARY) as [string, string][];
const en = EN_DICTIONARY as Record<string, string>;

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
}

describe("i18n dictionary parity", () => {
  it("has the same keys in pt-BR and en", () => {
    const pt = Object.keys(PT_BR_DICTIONARY).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(pt);
  });

  it("has no empty translations", () => {
    const empty = ptEntries
      .filter(([key, value]) => !value.trim() || !en[key]?.trim())
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it("keeps the same {placeholders} in both locales", () => {
    const mismatched = ptEntries
      .filter(([key, value]) => placeholders(value).join() !== placeholders(en[key] ?? "").join())
      .map(([key]) => key);
    expect(mismatched).toEqual([]);
  });

  it("usa {{chaves duplas}}: com uma só, o parâmetro aparece cru na tela", () => {
    const raw = [...ptEntries, ...(Object.entries(en) as [string, string][])]
      .filter(([, value]) => /(?<!\{)\{\w+\}(?!\})/.test(value))
      .map(([key]) => key);
    expect(raw).toEqual([]);
  });
});

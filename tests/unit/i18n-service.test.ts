import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EN_DICTIONARY } from "@/modules/i18n/dictionaries/en";
import { PT_BR_DICTIONARY } from "@/modules/i18n/dictionaries/pt-br";
import {
  applyLocaleToDocument,
  fetchUserLocalePreference,
  I18nServiceError,
  normalizeLocalePreference,
  persistUserLocalePreference,
  readLocalLocalePreference,
  translate,
  writeLocalLocalePreference,
  isDictionaryLoaded,
  loadDictionary,
} from "@/modules/i18n/i18n-service";
import {
  detectDeviceLocale,
  normalizeLocaleTag,
  resolveEffectiveLocale,
} from "@/modules/i18n/locale-catalog";

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{\{\w+\}\}/g) ?? [];
  return [...matches].sort();
}

describe("i18n locale catalog & dictionaries", () => {
  it("detects device locale from navigator languages with pt-BR fallback", () => {
    expect(
      detectDeviceLocale({ language: "en-US", languages: ["en-US", "pt-BR"] }),
    ).toBe("en");
    expect(
      detectDeviceLocale({ language: "pt-BR", languages: ["pt-BR", "en-US"] }),
    ).toBe("pt-BR");
    expect(
      detectDeviceLocale({ language: "es-ES", languages: ["es-ES", "en-GB"] }),
    ).toBe("en");
    expect(
      detectDeviceLocale({ language: "fr-FR", languages: ["fr-FR"] }),
    ).toBe("pt-BR");
    expect(detectDeviceLocale(undefined)).toBe("pt-BR");
  });

  it("normalizes locale tags and resolves effective locale", () => {
    expect(normalizeLocaleTag("en_US")).toBe("en");
    expect(normalizeLocaleTag("pt-PT")).toBe("pt-BR");
    expect(normalizeLocaleTag(null)).toBe("pt-BR");

    expect(resolveEffectiveLocale("system", "en")).toBe("en");
    expect(resolveEffectiveLocale("system", "pt-BR")).toBe("pt-BR");
    expect(resolveEffectiveLocale("en", "pt-BR")).toBe("en");
    expect(resolveEffectiveLocale("pt-BR", "en")).toBe("pt-BR");
  });

  it("keeps strict key and placeholder parity between pt-BR and en dictionaries", () => {
    const ptKeys = Object.keys(PT_BR_DICTIONARY).sort();
    const enKeys = Object.keys(EN_DICTIONARY).sort();
    expect(enKeys).toEqual(ptKeys);

    for (const key of ptKeys as Array<keyof typeof PT_BR_DICTIONARY>) {
      expect(PT_BR_DICTIONARY[key].trim().length).toBeGreaterThan(0);
      expect(EN_DICTIONARY[key].trim().length).toBeGreaterThan(0);
      expect(extractPlaceholders(EN_DICTIONARY[key])).toEqual(
        extractPlaceholders(PT_BR_DICTIONARY[key]),
      );
    }
  });

  it("falls back to Portuguese until the English dictionary loads (PERF-01)", async () => {
    expect(isDictionaryLoaded("en")).toBe(false);
    expect(translate("en", "nav.friendsWithRequests", { count: 3 })).toBe(
      "Amigos (pedidos pendentes: 3)",
    );
    await loadDictionary("en");
    expect(isDictionaryLoaded("en")).toBe(true);
  });

  it("interpolates variables safely without executing markup", async () => {
    await loadDictionary("en");
    expect(
      translate("pt-BR", "nav.friendsWithRequests", { count: 3 }),
    ).toBe("Amigos (pedidos pendentes: 3)");
    expect(
      translate("en", "nav.friendsWithRequests", { count: 3 }),
    ).toBe("Friends (3 pending)");
    expect(
      translate("en", "lesson.testsPassed", { passed: 4, total: 5 }),
    ).toBe("4 of 5 tests passed");
  });
});

describe("i18n service persistence & document sync", () => {
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: vi.fn((key: string) => storageMap.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      storageMap.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      storageMap.delete(key);
    }),
  };

  beforeEach(() => {
    storageMap.clear();
    vi.stubGlobal("window", { localStorage: mockLocalStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("normalizes unknown preferences to system", () => {
    expect(normalizeLocalePreference("en")).toBe("en");
    expect(normalizeLocalePreference("pt-BR")).toBe("pt-BR");
    expect(normalizeLocalePreference("system")).toBe("system");
    expect(normalizeLocalePreference("fr-FR")).toBe("system");
    expect(normalizeLocalePreference(null)).toBe("system");
  });

  it("reads and writes localStorage globally and per userId", () => {
    expect(readLocalLocalePreference("user-1")).toBeNull();
    writeLocalLocalePreference("en", "user-1");
    expect(readLocalLocalePreference("user-1")).toBe("en");
    expect(readLocalLocalePreference(null)).toBe("en");
  });

  it("updates documentElement.lang", () => {
    const fakeDoc = {
      documentElement: { lang: "pt-BR" },
    } as unknown as Document;

    applyLocaleToDocument("en", fakeDoc);
    expect(fakeDoc.documentElement.lang).toBe("en");
  });

  it("fetches remote preferred_locale and caches locally", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { preferred_locale: "en" },
      error: null,
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });

    const client = { from } as unknown as Parameters<
      typeof fetchUserLocalePreference
    >[1];

    const result = await fetchUserLocalePreference(
      { id: "user-1", user_metadata: {} },
      client,
    );

    expect(result).toBe("en");
    expect(readLocalLocalePreference("user-1")).toBe("en");
  });

  it("rejects persistUserLocalePreference when authenticated session does not match userId", async () => {
    const client = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "other-user" } } },
          error: null,
        }),
      },
      from: vi.fn(),
    } as unknown as Parameters<typeof persistUserLocalePreference>[2];

    await expect(
      persistUserLocalePreference("user-1", "en", client),
    ).rejects.toBeInstanceOf(I18nServiceError);
  });

  it("persists preferred_locale to public.profiles for matching authenticated user", async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });

    const client = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: { user: { id: "user-1" } } },
          error: null,
        }),
      },
      from,
    } as unknown as Parameters<typeof persistUserLocalePreference>[2];

    const result = await persistUserLocalePreference("user-1", "en", client);
    expect(result).toEqual({ preference: "en", syncedToDb: true });
    expect(update).toHaveBeenCalledWith({ preferred_locale: "en" });
    expect(eq).toHaveBeenCalledWith("id", "user-1");
  });
});

describe("idioma inglês atrás de flag (I18N-01)", () => {
  it("só oferece English quando a flag englishLocale está ligada", async () => {
    const { visibleLocaleOptions } = await import("@/modules/i18n/locale-catalog");
    expect(visibleLocaleOptions(false).map((option) => option.id)).toEqual(["system", "pt-BR"]);
    expect(visibleLocaleOptions(true).map((option) => option.id)).toContain("en");
  });
});

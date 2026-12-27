import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import {
  requireSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import { isSchemaMismatchError } from "@/lib/supabase/errors";
import { assertAuthenticatedUserMatches } from "@/lib/supabase/session-guard";
import {
  PT_BR_DICTIONARY,
  type TranslationDictionary,
  type TranslationKey,
} from "@/modules/i18n/dictionaries/pt-br";
import {
  APP_LOCALE_PREFERENCES,
  DEFAULT_LOCALE_PREFERENCE,
  type AppLocale,
  type AppLocalePreference,
} from "@/modules/i18n/locale-catalog";

const LOCALE_GLOBAL_STORAGE_KEY = "codit:locale:v1";
const LOCALE_USER_STORAGE_PREFIX = "codit:locale:user:";

export const localePreferenceSchema = z.enum(APP_LOCALE_PREFERENCES);

export type TranslationParams = Record<string, string | number>;

export class I18nServiceError extends Error {
  readonly code?: string | undefined;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "I18nServiceError";
    this.code = code;
  }
}

// PERF-01: só o português entra no bundle inicial; os outros idiomas chegam sob
// demanda (loadDictionary) e, até lá, as chaves caem no português.
const DICTIONARIES: Partial<Record<AppLocale, TranslationDictionary>> = {
  "pt-BR": PT_BR_DICTIONARY,
};

export function isDictionaryLoaded(locale: AppLocale): boolean {
  return Boolean(DICTIONARIES[locale]);
}

export async function loadDictionary(locale: AppLocale): Promise<void> {
  if (DICTIONARIES[locale]) return;
  if (locale === "en") {
    const { EN_DICTIONARY } = await import("@/modules/i18n/dictionaries/en");
    DICTIONARIES.en = EN_DICTIONARY;
  }
}

export function getDictionary(locale: AppLocale): TranslationDictionary {
  return DICTIONARIES[locale] ?? PT_BR_DICTIONARY;
}

export function translate(
  locale: AppLocale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const dictionary = getDictionary(locale);
  const template = dictionary[key] ?? PT_BR_DICTIONARY[key] ?? key;

  if (!params) {
    return template;
  }

  return template.replace(/\{\{(\w+)\}\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

/** Idioma que já está na tela, para datas e números formatados fora do React. */
export function readScreenLocale(): AppLocale {
  return globalThis.document?.documentElement?.lang === "en" ? "en" : "pt-BR";
}

/** Para textos criados fora do React: usa o idioma que já está na tela. */
export function translateForScreen(key: TranslationKey, params?: TranslationParams): string {
  return translate(readScreenLocale(), key, params);
}

export function normalizeLocalePreference(raw: unknown): AppLocalePreference {
  const parsed = localePreferenceSchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  return DEFAULT_LOCALE_PREFERENCE;
}

function getStorageKey(userId?: string | null): string {
  return userId
    ? `${LOCALE_USER_STORAGE_PREFIX}${userId}`
    : LOCALE_GLOBAL_STORAGE_KEY;
}

export function readLocalLocalePreference(
  userId?: string | null,
): AppLocalePreference | null {
  if (typeof window === "undefined" || !window.localStorage) {
    return null;
  }

  try {
    const raw =
      (userId ? window.localStorage.getItem(getStorageKey(userId)) : null) ??
      window.localStorage.getItem(LOCALE_GLOBAL_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return normalizeLocalePreference(raw);
  } catch {
    return null;
  }
}

export function writeLocalLocalePreference(
  preference: AppLocalePreference,
  userId?: string | null,
): void {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }

  const normalized = normalizeLocalePreference(preference);
  try {
    window.localStorage.setItem(LOCALE_GLOBAL_STORAGE_KEY, normalized);
    if (userId) {
      window.localStorage.setItem(getStorageKey(userId), normalized);
    }
  } catch {
    // Ignora falha de cota ou modo privado.
  }
}

export function applyLocaleToDocument(
  locale: AppLocale,
  targetDoc: Document | undefined = typeof document !== "undefined"
    ? document
    : undefined,
): void {
  if (!targetDoc?.documentElement) {
    return;
  }
  targetDoc.documentElement.lang = locale;
}

function readMetadataLocale(
  user: Pick<User, "user_metadata">,
): AppLocalePreference | null {
  const metadata = user.user_metadata;
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  const candidate = (metadata as Record<string, unknown>).codit_locale;
  const parsed = localePreferenceSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export async function fetchUserLocalePreference(
  user: Pick<User, "id" | "user_metadata">,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<AppLocalePreference> {
  const localPref = readLocalLocalePreference(user.id);
  const metadataPref = readMetadataLocale(user);

  const { data, error } = await client
    .from("profiles")
    .select("preferred_locale")
    .eq("id", user.id)
    .maybeSingle();

  if (error || !data) {
    return localPref ?? metadataPref ?? DEFAULT_LOCALE_PREFERENCE;
  }

  const normalized = normalizeLocalePreference(
    (data as { preferred_locale?: unknown }).preferred_locale,
  );
  writeLocalLocalePreference(normalized, user.id);
  return normalized;
}

export async function persistUserLocalePreference(
  userId: string,
  preference: AppLocalePreference,
  client: CoditSupabaseClient = requireSupabaseClient(),
): Promise<{ preference: AppLocalePreference; syncedToDb: boolean }> {
  const normalized = normalizeLocalePreference(preference);
  writeLocalLocalePreference(normalized, userId);

  await assertAuthenticatedUserMatches(
    userId,
    client,
    (message) => new I18nServiceError(message, "AUTH_USER_MISMATCH"),
  );

  const { error } = await client
    .from("profiles")
    .update({ preferred_locale: normalized })
    .eq("id", userId);

  if (!error) {
    return { preference: normalized, syncedToDb: true };
  }

  if (isSchemaMismatchError(error)) {
    try {
      if (typeof client.auth?.updateUser === "function") {
        await client.auth.updateUser({
          data: { codit_locale: normalized },
        });
      }
    } catch {
      // Fallback silencioso: preferência já salva em localStorage.
    }
    return { preference: normalized, syncedToDb: false };
  }

  throw new I18nServiceError(
    "Não foi possível salvar a preferência de idioma na nuvem.",
    typeof (error as { code?: unknown }).code === "string"
      ? ((error as { code?: string }).code ?? undefined)
      : undefined,
  );
}

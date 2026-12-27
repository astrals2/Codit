import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { readScreenLocale, translateForScreen } from "@/modules/i18n/i18n-service";
import type {
  SandboxLanguage,
  SandboxVisibility,
} from "@/lib/supabase/database.types";
import { LANGUAGE_CATALOG } from "@/modules/sandbox/language-catalog";

export const SANDBOX_LANGUAGE_LABELS: Record<SandboxLanguage, string> = {
  html_css_js: LANGUAGE_CATALOG.html_css_js.label,
  html: LANGUAGE_CATALOG.html.label,
  css: LANGUAGE_CATALOG.css.label,
  javascript: LANGUAGE_CATALOG.javascript.label,
  typescript: LANGUAGE_CATALOG.typescript.label,
  python: LANGUAGE_CATALOG.python.label,
  react: LANGUAGE_CATALOG.react.label,
  nodejs: LANGUAGE_CATALOG.nodejs.label,
  java: LANGUAGE_CATALOG.java.label,
  csharp: LANGUAGE_CATALOG.csharp.label,
  cpp: LANGUAGE_CATALOG.cpp.label,
  go: LANGUAGE_CATALOG.go.label,
  rust: LANGUAGE_CATALOG.rust.label,
  sql: LANGUAGE_CATALOG.sql.label,
  php: LANGUAGE_CATALOG.php.label,
};

export const SANDBOX_VISIBILITY_LABEL_KEYS: Record<SandboxVisibility, TranslationKey> = {
  private: "visibility.private",
  friends: "visibility.friends",
  unlisted: "visibility.unlisted",
  public_portfolio: "visibility.public",
};

export function formatDatePtBr(isoDate: string): string {
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) {
    return translateForScreen("projectsShowcase.now");
  }

  return new Intl.DateTimeFormat(readScreenLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(parsed);
}

export function getInitials(
  name: string | null | undefined,
  fallback?: string | null,
): string {
  const source = (name || fallback || "C").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function isSafeHttpUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (!rawUrl) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const PREVIEW_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data: blob:;">';

/** `headScript` roda antes do código do autor (veja `buildSandboxGuestScript`). */
export function buildSafeHtmlPreviewDoc(sourceCode: string, headScript = ""): string {
  const trimmed = sourceCode.trim();
  const withoutDoctype = trimmed.replace(/^<!doctype[^>]*>\s*/i, "");

  if (/<(?:html|head|body)\b/i.test(withoutDoctype)) {
    return `<!DOCTYPE html>\n${PREVIEW_CSP_META}\n${headScript}\n${withoutDoctype}`;
  }

  return [
    "<!DOCTYPE html>",
    '<html lang="pt-BR">',
    "<head>",
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    PREVIEW_CSP_META,
    headScript,
    "<style>",
    "body { font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; margin: 16px; color: #141224; background: #ffffff; line-height: 1.5; }",
    "</style>",
    "</head>",
    "<body>",
    sourceCode,
    "</body>",
    "</html>",
  ].join("\n");
}

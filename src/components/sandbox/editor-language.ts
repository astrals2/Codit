import type { SandboxLanguage } from "@/lib/supabase/database.types";

// Fora do arquivo do editor: importar daqui não puxa o CodeMirror inteiro.

export type CodeEditorLanguage =
  | "html"
  | "css"
  | "javascript"
  | "typescript"
  | "jsx"
  | "plain";

export function mapSandboxLanguageToEditor(
  language: SandboxLanguage,
): CodeEditorLanguage {
  if (language === "html_css_js" || language === "html") {
    return "html";
  }
  if (language === "css") {
    return "css";
  }
  if (language === "javascript" || language === "nodejs") {
    return "javascript";
  }
  if (language === "typescript") {
    return "typescript";
  }
  if (language === "react") {
    return "jsx";
  }
  return "plain";
}

export function mapFilePathToEditorLanguage(
  filePath: string,
  fallbackLanguage: SandboxLanguage,
): CodeEditorLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return "html";
  }
  if (lower.endsWith(".css")) {
    return "css";
  }
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".json")) {
    return "javascript";
  }
  if (lower.endsWith(".ts")) {
    return "typescript";
  }
  if (lower.endsWith(".jsx") || lower.endsWith(".tsx")) {
    return "jsx";
  }
  return mapSandboxLanguageToEditor(fallbackLanguage);
}

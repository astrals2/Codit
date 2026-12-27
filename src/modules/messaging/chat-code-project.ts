import type { CoditSupabaseClient } from "@/lib/supabase/client";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import { markProjectAsReceived } from "@/modules/sandbox/received-projects";
import { createSandboxProject } from "@/modules/sandbox/sandbox-project-service";

const PROJECT_LANGUAGES: Record<string, SandboxLanguage> = {
  js: "javascript",
  javascript: "javascript",
  ts: "typescript",
  typescript: "typescript",
  jsx: "react",
  tsx: "react",
  react: "react",
  py: "python",
  python: "python",
  html: "html",
  css: "css",
  sql: "sql",
  java: "java",
  cs: "csharp",
  csharp: "csharp",
  "c#": "csharp",
  cpp: "cpp",
  "c++": "cpp",
  go: "go",
  rust: "rust",
  rs: "rust",
  php: "php",
};

/** Linguagem de projeto do bloco; `null` esconde o botão "Abrir como projeto". */
export function resolveProjectLanguage(language: string | null | undefined): SandboxLanguage | null {
  return PROJECT_LANGUAGES[(language ?? "").trim().toLowerCase()] ?? null;
}

/** Guarda o trecho recebido como projeto privado de quem pediu. Nada é executado aqui. */
export async function createProjectFromSnippet(
  userId: string,
  input: { title: string; language: SandboxLanguage; code: string },
  client: CoditSupabaseClient,
): Promise<string> {
  const project = await createSandboxProject(
    userId,
    {
      title: input.title,
      primaryLanguage: input.language,
      sourceCode: input.code,
      visibility: "private",
    },
    client,
  );
  markProjectAsReceived(project.id);
  return project.id;
}

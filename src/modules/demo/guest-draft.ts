import { z } from "zod";
import type { AppLocale } from "@/modules/i18n/locale-catalog";
import {
  DEMO_EXAMPLES,
  findDemoExample,
  type DemoExample,
  type DemoExampleId,
} from "@/modules/demo/demo-examples";
import { validateProjectFilesMap } from "@/modules/sandbox/sandbox-files-config";
import type { CreateSandboxProjectInput } from "@/modules/sandbox/sandbox-project-service";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

/**
 * Rascunho da demonstração. Fica só neste navegador: nada vai para o banco nem
 * para a URL. Vira projeto quando a pessoa entra na conta e confirma.
 */
const STORAGE_PREFIX = "codit:demo-draft:v1:";
export const GUEST_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** O login devolve para cá, onde o cartão pede a confirmação. */
export const GUEST_DRAFT_RETURN_PATH = "/demo";

const exampleIds = DEMO_EXAMPLES.map((example) => example.id) as [
  DemoExampleId,
  ...DemoExampleId[],
];

const draftSchema = z.object({
  v: z.literal(1),
  exampleId: z.enum(exampleIds),
  locale: z.enum(["pt-BR", "en"]),
  files: z.record(z.string(), z.string()),
  updatedAt: z.number(),
  /** A pessoa pediu para salvar antes de entrar na conta. */
  importRequested: z.boolean(),
});

export type GuestDraft = z.infer<typeof draftSchema>;

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Um rascunho por exemplo: mexer em um não apaga o outro. */
export function guestDraftKey(exampleId: DemoExampleId): string {
  return `${STORAGE_PREFIX}${exampleId}`;
}

function defaultStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function hasSameFileNames(example: DemoExample, files: SandboxProjectFiles): boolean {
  const expected = Object.keys(example.files["pt-BR"]).sort().join("\n");
  return Object.keys(files).sort().join("\n") === expected;
}

export function readGuestDraft(
  exampleId: DemoExampleId,
  storage: DraftStorage | null = defaultStorage(),
  nowMs: number = Date.now(),
): GuestDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(guestDraftKey(exampleId));
    if (!raw) return null;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      const draft = parsed.data;
      const example = findDemoExample(draft.exampleId);
      const isFresh = nowMs - draft.updatedAt <= GUEST_DRAFT_TTL_MS;
      if (
        example?.id === exampleId &&
        isFresh &&
        hasSameFileNames(example, draft.files) &&
        validateProjectFilesMap(draft.files).valid
      ) {
        return draft;
      }
    }
    storage.removeItem(guestDraftKey(exampleId));
    return null;
  } catch {
    return null;
  }
}

/** `false` quando o navegador recusou a gravação (cheio ou bloqueado). */
export function writeGuestDraft(
  draft: Omit<GuestDraft, "v" | "updatedAt">,
  storage: DraftStorage | null = defaultStorage(),
  nowMs: number = Date.now(),
): boolean {
  if (!storage || !validateProjectFilesMap(draft.files).valid) return false;
  try {
    storage.setItem(
      guestDraftKey(draft.exampleId),
      JSON.stringify({ v: 1, ...draft, updatedAt: nowMs } satisfies GuestDraft),
    );
    return true;
  } catch {
    return false;
  }
}

/** O mais recente primeiro; com `onlyRequested`, só os que a pessoa pediu para salvar. */
export function findLatestGuestDraft(
  options: { onlyRequested?: boolean } = {},
  storage: DraftStorage | null = defaultStorage(),
  nowMs: number = Date.now(),
): GuestDraft | null {
  return (
    exampleIds
      .map((id) => readGuestDraft(id, storage, nowMs))
      .filter((draft): draft is GuestDraft => draft !== null)
      .filter((draft) => !options.onlyRequested || draft.importRequested)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null
  );
}

export function clearGuestDraft(
  exampleId: DemoExampleId,
  storage: DraftStorage | null = defaultStorage(),
): void {
  try {
    storage?.removeItem(guestDraftKey(exampleId));
  } catch {
    // Nada a limpar.
  }
}

export function isDraftUnchanged(
  example: DemoExample,
  locale: AppLocale,
  files: SandboxProjectFiles,
): boolean {
  const original = example.files[locale];
  return Object.keys(original).every((path) => original[path] === files[path]);
}

/** Projeto privado equivalente ao rascunho. */
export function guestDraftToProjectInput(draft: GuestDraft): CreateSandboxProjectInput {
  const example = findDemoExample(draft.exampleId) ?? DEMO_EXAMPLES[0]!;
  return {
    title: example.title[draft.locale],
    primaryLanguage: example.language,
    sourceCode: draft.files[example.entryFile] ?? "",
    files: draft.files,
    entryFile: example.entryFile,
    visibility: "private",
  };
}

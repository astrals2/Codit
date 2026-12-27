import type { TranslationKey } from "@/modules/i18n/dictionaries/pt-br";
import { readScreenLocale } from "@/modules/i18n/i18n-service";
import type {
  SandboxLanguage,
  SandboxProjectFilesJson,
  SandboxProjectRow,
  SandboxVisibility,
} from "@/lib/supabase/database.types";

export interface ProjectStudioSubmitPayload {
  title: string;
  description: string;
  primaryLanguage: SandboxLanguage;
  visibility: SandboxVisibility;
  sourceCode: string;
  files?: SandboxProjectFilesJson | null;
  entryFile?: string | null;
  isPinned: boolean;
  tags: string[];
  repositoryUrl: string;
  liveUrl: string;
}

export type AutoSaveStatus =
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "conflict"
  | "error";

export interface ProjectStudioModalProps {
  userId?: string | null;
  currentUsername?: string;
  currentDisplayName?: string;
  isCollaboratorMode?: boolean;
  ownerUsername?: string | null;
  editingProject: SandboxProjectRow | null;
  initialLanguage?: SandboxLanguage;
  isSaving: boolean;
  isOnline: boolean;
  error: string | null;
  message: string | null;
  onClose: () => void;
  onSubmit: (payload: ProjectStudioSubmitPayload) => Promise<void>;
  onAutoSave?: (
    payload: ProjectStudioSubmitPayload,
    summary?: string,
  ) => Promise<SandboxProjectRow>;
  onReloadProject?: () => Promise<SandboxProjectRow | null>;
  onLeaveCollaboration?: () => Promise<void>;
}

export const VISIBILITY_OPTIONS: ReadonlyArray<{ id: SandboxVisibility; labelKey: TranslationKey }> = [
  { id: "private", labelKey: "visibility.private" },
  { id: "friends", labelKey: "visibility.friends" },
  { id: "unlisted", labelKey: "visibility.unlisted" },
  { id: "public_portfolio", labelKey: "visibility.public" },
];

export const AUTO_SAVE_DEBOUNCE_MS = 1500;

export function formatVersionTimestamp(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat(readScreenLocale(), {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export function canFormatStudioLanguage(
  language: SandboxLanguage,
  isMultiFile: boolean,
): boolean {
  if (isMultiFile) {
    return true;
  }
  return (
    language === "javascript" ||
    language === "nodejs" ||
    language === "html" ||
    language === "css" ||
    language === "html_css_js"
  );
}

export function normalizeProjectTag(
  rawTag: string,
  existingTags: ReadonlyArray<string>,
): string | null {
  const cleaned = rawTag.replace(/^#+/, "").trim();
  if (!cleaned || cleaned.length > 24 || existingTags.length >= 6) {
    return null;
  }
  const duplicate = existingTags.some(
    (item) => item.toLowerCase() === cleaned.toLowerCase(),
  );
  return duplicate ? null : cleaned;
}

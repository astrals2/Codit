"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getSupabaseClient } from "@/lib/supabase/client";
import { useIsOnline } from "@/lib/use-is-online";
import { useAuth } from "@/modules/auth/auth-provider";
import { findDemoExample } from "@/modules/demo/demo-examples";
import {
  clearGuestDraft,
  findLatestGuestDraft,
  guestDraftToProjectInput,
  readGuestDraft,
} from "@/modules/demo/guest-draft";
import { useI18n } from "@/modules/i18n/i18n-provider";

/**
 * Pergunta antes de levar o rascunho da demonstração para a conta. O rascunho
 * só sai do navegador depois que o projeto foi criado ou a pessoa descartou.
 */
export function GuestDraftImportCard() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const isOnline = useIsOnline();
  const router = useRouter();
  const [draft, setDraft] = useState(() => findLatestGuestDraft({ onlyRequested: true }));
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");

  if (!user || !draft) return null;
  const title = findDemoExample(draft.exampleId)?.title[locale] ?? "";

  async function handleImport() {
    const client = getSupabaseClient();
    if (!user || !draft || !client || status === "saving") return;
    setStatus("saving");
    try {
      const { createSandboxProject } = await import("@/modules/sandbox/sandbox-project-service");
      // O editor logo abaixo pode ter mudado o rascunho depois que o cartão abriu.
      const latest = readGuestDraft(draft.exampleId) ?? draft;
      const created = await createSandboxProject(user.id, guestDraftToProjectInput(latest), client);
      clearGuestDraft(draft.exampleId);
      router.push(`/projetos?projeto=${encodeURIComponent(created.id)}`);
    } catch {
      setStatus("error");
    }
  }

  function handleDiscard() {
    if (draft) clearGuestDraft(draft.exampleId);
    setDraft(null);
  }

  return (
    <section
      aria-labelledby="guest-draft-title"
      className="flex flex-col gap-4 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
    >
      <div className="min-w-0 space-y-1">
        <h2 id="guest-draft-title" className="text-base font-semibold text-[var(--text-primary)]">
          {t("demo.import.title", { title })}
        </h2>
        <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("demo.import.detail")}
        </p>
        <p role="alert" className="text-sm text-[var(--status-error)]">
          {status === "error" ? t("demo.import.error") : ""}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button
          size="lg"
          onClick={() => void handleImport()}
          disabled={status === "saving" || !isOnline}
        >
          {status === "saving" ? t("demo.import.saving") : t("demo.import.confirm")}
        </Button>
        <Button variant="ghost" size="lg" onClick={handleDiscard} disabled={status === "saving"}>
          {t("demo.import.discard")}
        </Button>
      </div>
    </section>
  );
}

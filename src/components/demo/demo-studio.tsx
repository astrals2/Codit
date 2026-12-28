"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { DemoWorkbench } from "@/components/demo/demo-workbench";
import { GuestDraftImportCard } from "@/components/demo/guest-draft-import-card";
import { LanguageIcon } from "@/components/sandbox/language-icon";
import { useAuth } from "@/modules/auth/auth-provider";
import { DEMO_EXAMPLES, type DemoExampleId } from "@/modules/demo/demo-examples";
import {
  findLatestGuestDraft,
  GUEST_DRAFT_RETURN_PATH,
  readGuestDraft,
  writeGuestDraft,
} from "@/modules/demo/guest-draft";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

const subscribeNever = () => () => undefined;

/** `/demo?exemplo=python` abre direto nesse exemplo (a URL nunca leva código). */
function readRequestedExample(): DemoExampleId | null {
  if (typeof window === "undefined") return null;
  const id = new URLSearchParams(window.location.search).get("exemplo");
  return DEMO_EXAMPLES.find((item) => item.id === id)?.id ?? null;
}

/** `/demo`: editar e rodar código de verdade, sem conta e sem gravar no banco. */
export function DemoStudio() {
  const { t, locale } = useI18n();
  const { user } = useAuth();
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<DemoExampleId | null>(null);
  const requestedId = useSyncExternalStore(subscribeNever, readRequestedExample, () => null);
  const [storedDraft, setDraft] = useState(() => {
    const requested = readRequestedExample();
    return requested ? readGuestDraft(requested) : findLatestGuestDraft();
  });
  // Muda a cada pedido de salvar, para o cartão reler o rascunho pedido agora.
  const [importRequest, setImportRequest] = useState(0);
  // O HTML exportado não conhece o rascunho: ele entra logo depois da hidratação.
  const isHydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const draft = isHydrated ? storedDraft : null;

  const exampleId = selectedId ?? requestedId ?? draft?.exampleId ?? "web";
  const example = DEMO_EXAMPLES.find((item) => item.id === exampleId) ?? DEMO_EXAMPLES[0]!;
  const activeDraft = draft?.exampleId === example.id ? draft : null;
  // O rascunho manda no idioma do código: trocar a interface não apaga o que foi escrito.
  const codeLocale = activeDraft?.locale ?? locale;
  const initialFiles = useMemo(
    () => ({ ...(activeDraft?.files ?? example.files[codeLocale]) }),
    [activeDraft, codeLocale, example],
  );

  function selectExample(id: DemoExampleId) {
    setDraft(readGuestDraft(id));
    setSelectedId(id);
  }

  function handleSave(files: SandboxProjectFiles): boolean {
    const saved = writeGuestDraft({
      exampleId: example.id,
      locale: codeLocale,
      files,
      importRequested: true,
    });
    if (!saved) return false;
    if (user) {
      setImportRequest((current) => current + 1);
      window.scrollTo({ top: 0 });
    } else {
      router.push(`/auth?mode=signup&next=${encodeURIComponent(GUEST_DRAFT_RETURN_PATH)}`);
    }
    return true;
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
      {user ? <GuestDraftImportCard key={importRequest} /> : null}

      <header className="space-y-2">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-balance text-[var(--text-primary)] sm:text-3xl">
          {t("demo.title")}
        </h1>
        <p className="max-w-[62ch] text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
          {t("demo.lead")}
        </p>
      </header>

      <div
        role="group"
        aria-label={t("demo.examples")}
        className="codit-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
      >
        {DEMO_EXAMPLES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === example.id}
            onClick={() => selectExample(item.id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
              item.id === example.id
                ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <LanguageIcon language={item.language} size={16} />
            {item.title[locale]}
          </button>
        ))}
      </div>

      <DemoWorkbench
        key={`${example.id}:${codeLocale}:${isHydrated && activeDraft ? "draft" : "original"}`}
        example={example}
        locale={codeLocale}
        initialFiles={initialFiles}
        onSave={handleSave}
      />
    </main>
  );
}

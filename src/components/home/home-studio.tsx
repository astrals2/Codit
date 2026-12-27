"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TintedCode } from "@/components/home/tinted-code";
import { Button } from "@/components/ui/button";
import { importWithRetry } from "@/lib/lazy-import";
import { DEMO_EXAMPLES } from "@/modules/demo/demo-examples";
import { isDraftUnchanged, writeGuestDraft } from "@/modules/demo/guest-draft";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { AppLocale } from "@/modules/i18n/locale-catalog";

// O sandbox só é baixado depois que o texto da página já apareceu.
const HomeStudioPreview = dynamic(
  () =>
    importWithRetry(() => import("@/components/home/home-studio-preview")).then(
      (module) => module.HomeStudioPreview,
    ),
  { ssr: false },
);

const EXAMPLE = DEMO_EXAMPLES[0]!;
const CODE_TEXT = "font-mono text-[13px] leading-[1.6] whitespace-pre [tab-size:2]";

export function HomeStudio() {
  const { locale } = useI18n();
  // Trocar o idioma troca o exemplo: nomes e textos do código também mudam.
  return <StudioFrame key={locale} locale={locale} />;
}

/** Estúdio da home: o código é editável e a prévia é o mesmo sandbox do produto. */
function StudioFrame({ locale }: { locale: AppLocale }) {
  const { t } = useI18n();
  const router = useRouter();
  const [files, setFiles] = useState(() => ({ ...EXAMPLE.files[locale] }));
  const [activeFile, setActiveFile] = useState(EXAMPLE.entryFile);
  const code = files[activeFile] ?? "";

  function handleContinue() {
    if (!isDraftUnchanged(EXAMPLE, locale, files)) {
      writeGuestDraft({ exampleId: EXAMPLE.id, locale, files, importRequested: false });
    }
    router.push(`/demo?exemplo=${EXAMPLE.id}`);
  }

  return (
    <section
      id="estudio"
      aria-labelledby="home-studio-title"
      className="scroll-mt-20 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 sm:px-4">
        <div className="min-w-0">
          <h2 id="home-studio-title" className="text-sm font-semibold text-[var(--text-primary)]">
            {t("home.studio.title")}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">{t("home.studio.hint")}</p>
        </div>
        <Button variant="secondary" className="min-h-11 lg:min-h-10" onClick={handleContinue}>
          {t("home.studio.continue")}
        </Button>
      </div>

      <div className="grid lg:h-[420px] lg:grid-cols-[148px_minmax(0,1.15fr)_minmax(0,1fr)]">
        <div
          role="group"
          aria-label={t("demo.files")}
          className="codit-no-scrollbar flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] p-2 lg:flex-col lg:border-r lg:border-b-0"
        >
          {Object.keys(files).map((path) => (
            <button
              key={path}
              type="button"
              aria-pressed={path === activeFile}
              onClick={() => setActiveFile(path)}
              className={`min-h-11 shrink-0 rounded-md px-2.5 text-left font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-primary)] lg:min-h-9 ${
                path === activeFile
                  ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              }`}
            >
              {path}
            </button>
          ))}
        </div>

        <div className="h-[260px] overflow-auto codit-code-surface bg-[var(--bg-code)] focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[var(--accent-primary)] lg:h-auto">
          <div className="relative min-h-full w-max min-w-full">
            <pre
              aria-hidden="true"
              className={`min-h-full p-4 text-[var(--text-primary)] ${CODE_TEXT}`}
            >
              <TintedCode code={code} path={activeFile} />
              {"\n"}
            </pre>
            <textarea
              value={code}
              onChange={(event) =>
                setFiles((current) => ({ ...current, [activeFile]: event.target.value }))
              }
              aria-label={t("demo.editor.label", { file: activeFile })}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              wrap="off"
              className={`absolute inset-0 size-full resize-none overflow-hidden border-0 bg-transparent p-4 text-transparent caret-[var(--text-primary)] outline-none ${CODE_TEXT}`}
            />
          </div>
        </div>

        <div className="flex h-[300px] min-w-0 flex-col border-t border-[var(--border-subtle)] lg:h-auto lg:border-t-0 lg:border-l">
          <HomeStudioPreview example={EXAMPLE} files={files} />
        </div>
      </div>
    </section>
  );
}

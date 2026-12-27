"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePagePreview } from "@/components/demo/use-page-preview";
import { mapFilePathToEditorLanguage } from "@/components/sandbox/editor-language";
import { SandboxFrame } from "@/components/sandbox/sandbox-frame";
import { Button, ButtonLink } from "@/components/ui/button";
import { importWithRetry } from "@/lib/lazy-import";
import { useAuth } from "@/modules/auth/auth-provider";
import type { DemoExample } from "@/modules/demo/demo-examples";
import {
  clearGuestDraft,
  isDraftUnchanged,
  readGuestDraft,
  writeGuestDraft,
} from "@/modules/demo/guest-draft";
import { useI18n } from "@/modules/i18n/i18n-provider";
import type { AppLocale } from "@/modules/i18n/locale-catalog";
import { runChatSnippet, type ChatRunResult } from "@/modules/messaging/chat-code-runner";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

// CodeMirror só é baixado aqui dentro; a página pública abre sem ele.
const SandboxCodeEditor = dynamic(
  () =>
    importWithRetry(() => import("@/components/sandbox/sandbox-code-editor")).then(
      (module) => module.SandboxCodeEditor,
    ),
  { ssr: false },
);

const DRAFT_SAVE_DELAY_MS = 600;

type RunState =
  | { status: "idle" }
  | { status: "running"; stage: "loading" | "running" }
  | { status: "done"; result: ChatRunResult };

type DraftStatus = "original" | "saved" | "failed";
type MobilePane = "code" | "result";

export function DemoWorkbench({
  example,
  locale,
  initialFiles,
  onSave,
}: {
  example: DemoExample;
  locale: AppLocale;
  initialFiles: SandboxProjectFiles;
  /** `false` quando o navegador não guardou o rascunho e o login o perderia. */
  onSave: (files: SandboxProjectFiles) => boolean;
}) {
  const { t } = useI18n();
  const [files, setFiles] = useState(initialFiles);
  const [activeFile, setActiveFile] = useState(example.entryFile);
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [showHint, setShowHint] = useState(false);
  const [pane, setPane] = useState<MobilePane>("code");
  const [draftStatus, setDraftStatus] = useState<DraftStatus>(() =>
    isDraftUnchanged(example, locale, initialFiles) ? "original" : "saved",
  );
  const runTokenRef = useRef(0);
  const goalId = useId();
  const { html: pageHtml, refresh: refreshPage, isStuck } = usePagePreview(example, files);
  const isPage = example.runner === "page";
  const isRunning = run.status === "running";
  const paths = Object.keys(files);

  useEffect(
    () => () => {
      runTokenRef.current += 1;
    },
    [],
  );

  // Só grava depois de uma edição: abrir a página não deixa nada no aparelho.
  useEffect(() => {
    if (files === initialFiles) return undefined;
    const timer = window.setTimeout(() => {
      if (isDraftUnchanged(example, locale, files)) {
        clearGuestDraft(example.id);
        setDraftStatus("original");
        return;
      }
      const saved = writeGuestDraft({
        exampleId: example.id,
        locale,
        files,
        // Editar depois de pedir para salvar não cancela o pedido.
        importRequested: readGuestDraft(example.id)?.importRequested ?? false,
      });
      setDraftStatus(saved ? "saved" : "failed");
    }, DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [example, files, initialFiles, locale]);

  const handleRun = useCallback(async () => {
    setPane("result");
    if (example.runner === "page") {
      refreshPage();
      return;
    }
    const token = runTokenRef.current + 1;
    runTokenRef.current = token;
    setRun({ status: "running", stage: "loading" });
    const result = await runChatSnippet(example.runner, files[example.entryFile] ?? "", {
      onStage: (stage) => {
        if (runTokenRef.current === token) setRun({ status: "running", stage });
      },
    });
    if (runTokenRef.current === token) setRun({ status: "done", result });
  }, [example, files, refreshPage]);

  function handleReset() {
    runTokenRef.current += 1;
    setFiles({ ...example.files[locale] });
    setActiveFile(example.entryFile);
    setRun({ status: "idle" });
    setShowHint(false);
  }

  const output = run.status === "done" ? run.result.output : "";
  const canCheckGoal = isPage || (run.status === "done" && !run.result.error);
  const goalReached = canCheckGoal && example.isGoalReached({ files, output });

  return (
    <>
      <section
        aria-label={t("demo.studio.label")}
        className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      >
        <div className="space-y-2 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
          <h2 id={goalId} className="text-sm font-semibold text-[var(--text-primary)]">
            {t("demo.goal.title")}
          </h2>
          <p className="max-w-[70ch] text-sm leading-relaxed text-[var(--text-secondary)]">
            {example.goal[locale]}
          </p>
          <div aria-live="polite" className="text-sm leading-relaxed">
            {goalReached ? (
              <p className="font-medium text-[var(--status-success)]">{example.success[locale]}</p>
            ) : showHint ? (
              <p className="text-[var(--text-primary)]">{example.hint[locale]}</p>
            ) : null}
          </div>
          {!goalReached && !showHint ? (
            <button
              type="button"
              onClick={() => setShowHint(true)}
              className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--accent-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] sm:min-h-8"
            >
              {t("demo.goal.hint")}
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 lg:flex">
          <div
            role="group"
            aria-label={t("demo.pane.label")}
            className="flex gap-1 lg:hidden"
          >
            {(["code", "result"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={pane === item}
                onClick={() => setPane(item)}
                className={`min-h-11 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  pane === item
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {t(item === "code" ? "demo.pane.code" : "demo.pane.result")}
              </button>
            ))}
          </div>
          <Button
            className="min-h-11 lg:min-h-10"
            onClick={() => void handleRun()}
            disabled={isRunning}
            aria-keyshortcuts="Control+Enter"
          >
            {isRunning ? t("demo.running") : t("demo.run")}
          </Button>
          <p
            role="status"
            className="text-xs text-[var(--text-secondary)] lg:order-first lg:mr-auto"
          >
            {t(
              draftStatus === "saved"
                ? "demo.draft.saved"
                : draftStatus === "failed"
                  ? "demo.draft.failed"
                  : "demo.draft.original",
            )}
          </p>
          <Button
            variant="ghost"
            className="min-h-11 justify-self-end lg:min-h-10"
            onClick={handleReset}
          >
            {t("demo.reset")}
          </Button>
        </div>

        <div className="grid lg:grid-cols-2">
          <div
            className={`min-w-0 flex-col border-[var(--border-subtle)] lg:flex lg:border-r ${
              pane === "code" ? "flex" : "hidden"
            }`}
          >
            {paths.length > 1 ? (
              <div
                role="group"
                aria-label={t("demo.files")}
                className="codit-no-scrollbar flex gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-2 py-1"
              >
                {paths.map((path) => (
                  <button
                    key={path}
                    type="button"
                    aria-pressed={path === activeFile}
                    onClick={() => setActiveFile(path)}
                    className={`min-h-11 shrink-0 rounded-md px-3 font-mono text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-primary)] lg:min-h-9 ${
                      path === activeFile
                        ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {path}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex h-[380px] flex-col lg:h-[440px] codit-code-surface bg-[var(--bg-code)]">
              <SandboxCodeEditor
                key={activeFile}
                value={files[activeFile] ?? ""}
                language={mapFilePathToEditorLanguage(activeFile, example.language)}
                ariaLabel={t("demo.editor.label", { file: activeFile })}
                onChange={(next) => setFiles((current) => ({ ...current, [activeFile]: next }))}
                onRunShortcut={() => void handleRun()}
                minHeight="100%"
              />
            </div>
          </div>

          <div
            className={`min-h-[380px] min-w-0 flex-col lg:flex lg:min-h-[440px] ${
              pane === "result" ? "flex" : "hidden"
            }`}
          >
            {isPage ? (
              <>
                {isStuck ? (
                  <p
                    role="alert"
                    className="border-b border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-2.5 text-sm text-[var(--text-primary)]"
                  >
                    {t("demo.page.stuck")}
                  </p>
                ) : null}
                <SandboxFrame
                  html={pageHtml}
                  title={t("demo.page.frameTitle")}
                  className="min-h-0 w-full flex-1 border-0 bg-[var(--bg-canvas)]"
                />
              </>
            ) : (
              <div
                aria-live="polite"
                aria-busy={isRunning}
                className="codit-code-surface flex-1 overflow-auto bg-[var(--bg-code)] p-4 font-mono text-[13px] leading-relaxed text-[var(--text-primary)]"
              >
                {run.status === "idle" ? (
                  <p className="font-sans text-sm text-[var(--text-secondary)]">
                    {t("demo.output.idle")}
                  </p>
                ) : null}
                {run.status === "running" ? (
                  <p className="font-sans text-sm text-[var(--text-secondary)]">
                    {t(
                      run.stage === "loading"
                        ? example.runner === "python"
                          ? "demo.output.loadingPython"
                          : "demo.output.loading"
                        : "demo.output.running",
                    )}
                  </p>
                ) : null}
                {run.status === "done" ? (
                  <>
                    {run.result.output ? (
                      <pre className="whitespace-pre-wrap break-words">{run.result.output}</pre>
                    ) : null}
                    {run.result.error ? (
                      <pre className="whitespace-pre-wrap break-words text-[var(--status-error)]">
                        {run.result.error}
                      </pre>
                    ) : null}
                    {!run.result.output && !run.result.error ? (
                      <p className="font-sans text-sm text-[var(--text-secondary)]">
                        {t("demo.output.empty")}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </section>

      <SaveStrip
        onSave={() => {
          if (!onSave(files)) setDraftStatus("failed");
        }}
      />
    </>
  );
}

function SaveStrip({ onSave }: { onSave: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  return (
    <section
      aria-labelledby="demo-save-title"
      className="flex flex-col gap-4 border-t border-[var(--border-subtle)] pt-6 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <h2
          id="demo-save-title"
          className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
        >
          {t("demo.save.title")}
        </h2>
        <p className="max-w-[60ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          {t(user ? "demo.save.detailSignedIn" : "demo.save.detail")}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button size="lg" onClick={onSave}>
          {t(user ? "demo.save.ctaSignedIn" : "demo.save.cta")}
        </Button>
        <ButtonLink href="/trilhas" variant="secondary" size="lg">
          {t("demo.save.tracks")}
        </ButtonLink>
      </div>
    </section>
  );
}

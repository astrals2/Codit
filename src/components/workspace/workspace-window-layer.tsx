"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { SandboxPreview } from "@/components/sandbox/sandbox-preview";
import { ConsoleView } from "@/components/workspace/console-view";
import { DetachedHost } from "@/components/workspace/detached-host";
import { FloatingWindow } from "@/components/workspace/floating-window";
import { LocalToolsLauncher } from "@/components/workspace/local-tools-launcher";
import type { SandboxLanguage } from "@/lib/supabase/database.types";
import { getLanguageMeta } from "@/modules/sandbox/language-catalog";
import {
  canDetachWindows,
  openDetachedWindow,
} from "@/modules/workspace/detached-window";
import { disposeRunSessions } from "@/modules/workspace/run-session-store";
import {
  clampWorkspace,
  closeWindow,
  focusWindow,
  MAIN_SOURCE,
  minimizeWindow,
  restoreWindow,
  setWindowRect,
  setWindowSource,
  toggleMaximizeWindow,
  type WorkspaceState,
  type WorkspaceWindow,
} from "@/modules/workspace/window-manager";
import { useI18n } from "@/modules/i18n/i18n-provider";

interface WorkspaceWindowLayerProps {
  workspace: WorkspaceState;
  /** Prefixo único desta instância do estúdio para as sessões de execução. */
  sessionScope: string;
  language: SandboxLanguage;
  sourceCode: string;
  projectFiles: Record<string, string>;
  entryFile: string;
  projectTitle: string;
  runTrigger: number;
  startPaused: boolean;
  onChange: (updater: (prev: WorkspaceState) => WorkspaceState) => void;
  assistant: ReactNode;
  /** Escopo das pastas autorizadas no desktop (um por projeto). */
  projectScope: string;
}

export function WorkspaceWindowLayer({
  workspace,
  sessionScope,
  language,
  sourceCode,
  projectFiles,
  entryFile,
  projectTitle,
  runTrigger,
  startPaused,
  onChange,
  assistant,
  projectScope,
}: WorkspaceWindowLayerProps) {
  const { t } = useI18n();
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => disposeRunSessions(`${sessionScope}:`), [sessionScope]);

  // Reencaixa janelas restauradas ou deixadas fora da área após redimensionar.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const bounds = { width: layer.clientWidth, height: layer.clientHeight };
      if (bounds.width === 0 || bounds.height === 0) return;
      onChange((prev) => clampWorkspace(prev, bounds));
    });
    observer.observe(layer);
    return () => observer.disconnect();
  }, [onChange]);

  const [detached, setDetached] = useState<
    {
      channelId: string;
      tool: "console" | "preview";
      source: string;
      title: string;
    }[]
  >([]);
  const dropDetached = useCallback((channelId: string) => {
    setDetached((prev) => prev.filter((item) => item.channelId !== channelId));
  }, []);

  const previews = workspace.windows.filter((item) => item.kind === "preview");

  function sourceLabel(source: string): string {
    const index = previews.findIndex((item) => item.id === source);
    return index < 0 ? "principal" : `preview ${index + 2}`;
  }

  function titleFor(item: WorkspaceWindow): string {
    if (item.kind === "assistant") return "Octopy";
    if (item.kind === "terminal" || item.kind === "agent") {
      const same = workspace.windows.filter((w) => w.kind === item.kind);
      const label = item.kind === "terminal" ? "Terminal" : t("agent.agent");
      return `${label} ${same.indexOf(item) + 1}`;
    }
    return item.kind === "preview"
      ? `Preview ${previews.indexOf(item) + 2}`
      : `Console · ${sourceLabel(item.source)}`;
  }

  // A janela interna sai de cena e a destacada passa a espelhar a mesma sessão.
  function detach(item: WorkspaceWindow) {
    if (item.kind !== "console" && item.kind !== "preview") return;
    const tool = item.kind;
    const channelId = crypto.randomUUID();
    const entry = {
      channelId,
      tool,
      source: item.source,
      title: titleFor(item),
    };
    setDetached((prev) => [...prev, entry]);
    void openDetachedWindow(channelId).then((opened) => {
      if (!opened) {
        dropDetached(channelId);
        return;
      }
      onChange((prev) => closeWindow(prev, item.id));
    });
  }

  const minimized = workspace.windows.filter(
    (item) => item.state === "minimized",
  );

  return (
    <div
      ref={layerRef}
      className="pointer-events-none absolute inset-0 z-[55] hidden overflow-hidden lg:block"
    >
      {workspace.windows.map((item) => (
        <FloatingWindow
          key={item.id}
          window={item}
          title={titleFor(item)}
          focused={workspace.focusedId === item.id}
          onFocus={() => onChange((prev) => focusWindow(prev, item.id))}
          onMinimize={() => onChange((prev) => minimizeWindow(prev, item.id))}
          onToggleMaximize={() =>
            onChange((prev) => toggleMaximizeWindow(prev, item.id))
          }
          onClose={() => {
            if (item.kind === "preview") {
              disposeRunSessions(`${sessionScope}:${item.id}`);
            }
            onChange((prev) => closeWindow(prev, item.id));
          }}
          onDetach={
            (item.kind === "console" || item.kind === "preview") &&
            canDetachWindows()
              ? () => detach(item)
              : undefined
          }
          onChangeRect={(rect) => {
            const layer = layerRef.current;
            if (!layer) return;
            const bounds = {
              width: layer.clientWidth,
              height: layer.clientHeight,
            };
            onChange((prev) => setWindowRect(prev, item.id, rect, bounds));
          }}
          toolbar={
            item.kind === "console" && previews.length > 0 ? (
              <select
                aria-label={t("workspaceWindowLayer.consoleSource")}
                value={item.source}
                onChange={(event) => {
                  const source = event.target.value;
                  onChange((prev) => setWindowSource(prev, item.id, source));
                }}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 text-[11px] text-[var(--text-primary)]"
              >
                {[MAIN_SOURCE, ...previews.map((preview) => preview.id)].map(
                  (source) => (
                    <option key={source} value={source}>
                      {sourceLabel(source)}
                    </option>
                  ),
                )}
              </select>
            ) : null
          }
        >
          {item.kind === "assistant" ? (
            assistant
          ) : item.kind === "terminal" || item.kind === "agent" ? (
            !isTauriDesktop() ? (
              <p className="p-3 text-xs text-[var(--text-secondary)]">
                {t("workspaceWindowLayer.onlyAvailableInTheCoditDesktop")}
              </p>
            ) : (
              <LocalToolsLauncher scope={projectScope} tool={item.kind} />
            )
          ) : item.kind === "console" ? (
            <ConsoleView
              sessionId={`${sessionScope}:${item.source}`}
              className="flex-1"
              bodyClassName="flex-1"
            />
          ) : !getLanguageMeta(language).supportsLivePreview ? (
            <p className="p-3 text-xs text-[var(--text-secondary)]">
              {t("workspaceWindowLayer.extraPreviewsAreAvailableForHtml")}
            </p>
          ) : (
            <SandboxPreview
              embedded
              sessionId={`${sessionScope}:${item.id}`}
              language={language}
              sourceCode={sourceCode}
              projectFiles={projectFiles}
              entryFile={entryFile}
              projectTitle={projectTitle}
              runTrigger={runTrigger}
              startPaused={startPaused}
              isVisible={item.state !== "minimized"}
            />
          )}
        </FloatingWindow>
      ))}

      {detached.map((entry) => (
        <DetachedHost
          key={entry.channelId}
          channelId={entry.channelId}
          sessionId={`${sessionScope}:${entry.source}`}
          tool={entry.tool}
          title={entry.title}
          preview={{
            language,
            sourceCode,
            projectFiles,
            entryFile,
            projectTitle,
            runTrigger,
          }}
          onGone={dropDetached}
        />
      ))}

      {minimized.length > 0 ? (
        <div
          aria-label={t("workspaceWindowLayer.minimizedWindows")}
          role="group"
          className="pointer-events-auto absolute bottom-2 left-2 z-[999] flex flex-wrap gap-1"
        >
          {minimized.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange((prev) => restoreWindow(prev, item.id))}
              className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] shadow-sm"
            >
              {titleFor(item)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

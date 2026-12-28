"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AgentView } from "@/components/workspace/agent-view";
import { isTauriDesktop } from "@/lib/desktop-updater";
import { importWithRetry } from "@/lib/lazy-import";
import type { LocalTool } from "@/modules/workspace/local-tools-window";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

// O xterm só é baixado quando o terminal é aberto.
const TerminalView = dynamic(
  () => importWithRetry(() => import("@/components/workspace/terminal-view")),
  { ssr: false },
);

const SCOPE_PATTERN = /^[\w:.-]{1,120}$/;

/**
 * Conteúdo da janela `bridge` do desktop (SEC-01): terminal e agentes do
 * projeto, sem chat, comunidade nem perfis. Só esta janela tem permissão para
 * os comandos do bridge.
 */
export function LocalToolsView() {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const rawScope = searchParams.get("escopo") ?? "";
  const scope = SCOPE_PATTERN.test(rawScope) ? rawScope : null;
  const initialTool: LocalTool =
    searchParams.get("ferramenta") === "agent" ? "agent" : "terminal";
  const [tool, setTool] = useState<LocalTool>(initialTool);

  useEffect(() => {
    document.title = translateForScreen("localTools.localToolsCodit");
  }, []);

  const tabClass = (active: boolean) =>
    `min-h-9 rounded-md px-3 text-sm font-medium transition-colors ${
      active
        ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    }`;

  return (
    <main className="fixed inset-0 z-[100] flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3 py-2">
        <h1 className="font-display text-sm font-semibold">{t("localTools.localTools")}</h1>
        <div role="tablist" aria-label={t("localTools.tool")} className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={tool === "terminal"}
            onClick={() => setTool("terminal")}
            className={tabClass(tool === "terminal")}
          >
            Terminal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tool === "agent"}
            onClick={() => setTool("agent")}
            className={tabClass(tool === "agent")}
          >
            {t("agent.agent")}
          </button>
        </div>
      </header>
      {!isTauriDesktop() ? (
        <p role="status" className="p-4 text-sm text-[var(--text-secondary)]">
          {t("localTools.terminalAndAgentsOnlyWorkIn")}
        </p>
      ) : !scope ? (
        <p role="status" className="p-4 text-sm text-[var(--text-secondary)]">
          {t("localTools.openThisWindowFromTheStudio")}
        </p>
      ) : (
        <div role="tabpanel" className="flex min-h-0 flex-1 flex-col">
          {tool === "terminal" ? (
            <TerminalView scope={scope} />
          ) : (
            <AgentView scope={scope} />
          )}
        </div>
      )}
    </main>
  );
}

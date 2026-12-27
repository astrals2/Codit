"use client";

import { useEffect, useRef, useState } from "react";
import {
  openLocalToolsWindow,
  type LocalTool,
} from "@/modules/workspace/local-tools-window";
import { useI18n } from "@/modules/i18n/i18n-provider";

/**
 * Terminal e agentes não rodam na janela principal (SEC-01): ela mostra chat,
 * comunidade e perfis de outras pessoas. Este painel abre a janela dedicada.
 */
export function LocalToolsLauncher({
  scope,
  tool,
}: {
  scope: string;
  tool: LocalTool;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"opening" | "open" | "failed">("opening");
  const openedRef = useRef(false);

  async function open() {
    setStatus("opening");
    const ok = await openLocalToolsWindow(scope, tool).catch(() => false);
    setStatus(ok ? "open" : "failed");
  }

  useEffect(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    void openLocalToolsWindow(scope, tool)
      .catch(() => false)
      .then((ok) => setStatus(ok ? "open" : "failed"));
  }, [scope, tool]);

  const label = tool === "terminal" ? "o terminal" : "o agente";
  return (
    <div className="flex flex-1 flex-col items-start gap-3 p-4 text-sm text-[var(--text-secondary)]">
      <p role="status">
        {status === "opening"
          ? `Abrindo ${label} numa janela separada...`
          : status === "open"
            ? t("localToolsLauncher.weOpenedLabelInASeparate", { label })
            : t("localToolsLauncher.couldNotOpenLabelTryAgain", { label })}
      </p>
      <button
        type="button"
        onClick={() => void open()}
        disabled={status === "opening"}
        className="inline-flex min-h-9 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-sm font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
      >
        {t("localToolsLauncher.openTheWindowAgain")}
      </button>
    </div>
  );
}

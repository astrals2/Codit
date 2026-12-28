"use client";

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import {
  desktopBridge,
  type AuthorizedFolder,
} from "@/modules/workspace/desktop-bridge";
import { useI18n } from "@/modules/i18n/i18n-provider";
import { translateForScreen } from "@/modules/i18n/i18n-service";

const BUTTON =
  "rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]";

export default function TerminalView({ scope }: { scope: string }) {
  const { t } = useI18n();
  const [folder, setFolder] = useState<AuthorizedFolder | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open(pick: boolean) {
    setError(null);
    try {
      const next = pick
        ? await desktopBridge.pickFolder(scope)
        : desktopBridge.folderFor(scope);
      if (next) setFolder(next);
    } catch (err) {
      setError(String(err));
    }
  }

  if (folder) return <TerminalSession folder={folder} />;
  const known = desktopBridge.folderFor(scope);
  return (
    <div className="flex flex-1 flex-col items-start gap-2 p-3 text-xs text-[var(--text-secondary)]">
      <p>
        {t("terminal.theTerminalIsYourComputerS")}
      </p>
      <div className="flex flex-wrap gap-2">
        {known ? (
          <button
            type="button"
            onClick={() => void open(false)}
            className={BUTTON}
          >
            {t("terminal.openIn")} {known.name}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => void open(true)}
          className={BUTTON}
        >
          {t("agent.chooseFolder")}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[var(--status-error)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TerminalSession({ folder }: { folder: AuthorizedFolder }) {
  const { t } = useI18n();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState(folder.path);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const css = getComputedStyle(host);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const terminal = new Terminal({
      fontSize: 12,
      fontFamily: "ui-monospace, Consolas, monospace",
      scrollback: 2000,
      cursorBlink: true,
      theme: {
        background: color("--bg-code"),
        foreground: color("--text-primary"),
        cursor: color("--accent-primary"),
      },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    // F6 devolve o foco ao Codit; as demais teclas pertencem ao shell.
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.key !== "F6") return true;
      event.preventDefault();
      host.closest("section")?.querySelector("button")?.focus();
      return false;
    });

    let id: string | null = null;
    let disposed = false;
    const refit = () => {
      if (host.clientWidth === 0 || host.clientHeight === 0) return;
      fit.fit();
      if (id)
        void desktopBridge.resizeTerminal(id, terminal.cols, terminal.rows);
    };
    refit();
    const observer = new ResizeObserver(refit);
    observer.observe(host);
    const input = terminal.onData((data) => {
      if (id) void desktopBridge.writeTerminal(id, data).catch(() => undefined);
    });

    desktopBridge
      .openTerminal(folder.id, terminal.cols, terminal.rows)
      .then((opened) => {
        if (disposed) return void desktopBridge.closeTerminal(opened);
        id = opened;
        desktopBridge.watchTerminal(
          opened,
          (data) => terminal.write(data),
          () => setStatus(translateForScreen("terminal.processEnded")),
        );
      })
      .catch((err: unknown) => setStatus(String(err)));

    return () => {
      disposed = true;
      observer.disconnect();
      input.dispose();
      terminal.dispose();
      if (id) void desktopBridge.closeTerminal(id).catch(() => undefined);
    };
  }, [folder]);

  return (
    <div className="flex min-h-0 flex-1 flex-col codit-code-surface">
      <p
        role="status"
        className="shrink-0 truncate px-2 py-1 font-mono text-[11px] text-[var(--text-muted)]"
      >
        {status} · {t("terminal.f6LeavesTheTerminal")}
      </p>
      <div
        ref={hostRef}
        data-captures-keys
        className="min-h-0 flex-1 px-2 pb-1"
      />
    </div>
  );
}

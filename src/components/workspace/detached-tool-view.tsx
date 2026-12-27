"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SandboxPreview } from "@/components/sandbox/sandbox-preview";
import { ConsoleList } from "@/components/workspace/console-view";
import {
  connectDetachedViewer,
  isValidChannelId,
  type DetachedState,
} from "@/modules/workspace/cross-window-bus";
import { useI18n } from "@/modules/i18n/i18n-provider";

export function DetachedToolView() {
  const { t } = useI18n();
  const channelId = useSearchParams().get("canal");
  const [state, setState] = useState<DetachedState | null>(null);
  const [hostClosed, setHostClosed] = useState(false);
  const viewerRef = useRef<ReturnType<typeof connectDetachedViewer> | null>(
    null,
  );

  useEffect(() => {
    if (!isValidChannelId(channelId)) return;
    const viewer = connectDetachedViewer(channelId, {
      onState: (next) => {
        setState(next);
        setHostClosed(false);
      },
      onHostClosed: () => setHostClosed(true),
    });
    viewerRef.current = viewer;
    const leave = () => viewer.close();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      viewer.close();
    };
  }, [channelId]);

  useEffect(() => {
    if (state) document.title = `${state.title} · Codit`;
  }, [state]);

  return (
    <main className="fixed inset-0 z-[100] flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      {hostClosed || !state ? (
        <p role="status" className="p-4 text-sm text-[var(--text-secondary)]">
          {hostClosed
            ? t("detachedTool.theStudioWasClosedOrReloaded")
            : t("detachedTool.waitingForTheStudioOpenThis")}
        </p>
      ) : null}
      {state && !hostClosed ? (
        state.tool === "console" ? (
          <ConsoleList
            logs={state.logs}
            onClear={() => viewerRef.current?.clear()}
            className="flex-1"
            bodyClassName="flex-1"
          />
        ) : state.preview ? (
          <SandboxPreview embedded {...state.preview} />
        ) : null
      ) : null}
    </main>
  );
}

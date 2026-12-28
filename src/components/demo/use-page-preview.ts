"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DemoExample } from "@/modules/demo/demo-examples";
import { SANDBOX_MESSAGE_SOURCE } from "@/modules/sandbox/guest";
import { compileProjectFilesToSource, type SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";
import {
  buildSandboxedPreviewDocument,
  SANDBOX_EXECUTION_TIMEOUT_MS,
} from "@/modules/sandbox/sandbox-runner";

const PAGE_REFRESH_DELAY_MS = 500;

/** Página montada a partir dos arquivos, com novo identificador a cada execução. */
export function usePagePreview(example: DemoExample, files: SandboxProjectFiles) {
  const [source, setSource] = useState(() => ({ files, serial: 1 }));
  const [stuckSerial, setStuckSerial] = useState<number | null>(null);
  const runId = `codit-demo-${source.serial}`;
  const isPage = example.runner === "page";

  const refresh = useCallback(() => {
    setSource((current) => ({ files, serial: current.serial + 1 }));
  }, [files]);

  useEffect(() => {
    if (!isPage || source.files === files) return undefined;
    const timer = window.setTimeout(refresh, PAGE_REFRESH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [files, isPage, refresh, source.files]);

  const html = useMemo(
    () =>
      isPage
        ? buildSandboxedPreviewDocument(
            example.language,
            compileProjectFilesToSource(example.language, source.files, example.entryFile),
            runId,
          )
        : "",
    [example.entryFile, example.language, isPage, runId, source.files],
  );

  useEffect(() => {
    if (!isPage) return undefined;
    const timer = window.setTimeout(
      () => setStuckSerial(source.serial),
      SANDBOX_EXECUTION_TIMEOUT_MS,
    );
    // `runId` só existe no documento desta execução; mensagens de outra são ignoradas.
    function onMessage(event: MessageEvent) {
      const data = event.data as { source?: string; runId?: string; type?: string } | undefined;
      if (data?.source === SANDBOX_MESSAGE_SOURCE && data.runId === runId && data.type === "ready") {
        window.clearTimeout(timer);
      }
    }
    window.addEventListener("message", onMessage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
    };
  }, [isPage, runId, source.serial]);

  return { html, refresh, isStuck: stuckSerial === source.serial };
}

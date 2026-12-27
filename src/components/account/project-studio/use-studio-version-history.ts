"use client";

import { translateForScreen } from "@/modules/i18n/i18n-service";
import { useCallback, useMemo, useState } from "react";

import { emitProblemToast } from "@/lib/app-toast";
import { getSupabaseClient } from "@/lib/supabase/client";
import type {
  SandboxLanguage,
  SandboxProjectVersionRow,
} from "@/lib/supabase/database.types";
import { computeProjectVersionDiff } from "@/modules/sandbox/sandbox-diff";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";
import {
  buildSandboxProblemDetails,
  listSandboxProjectVersions,
} from "@/modules/sandbox/sandbox-project-service";

interface UseStudioVersionHistoryParams {
  userId: string | null;
  projectId: string | null;
  language: SandboxLanguage;
  sourceCode: string;
  files: SandboxProjectFiles;
}

/** Estado e ações do histórico de versões (snapshots) e do diff do estúdio. */
export function useStudioVersionHistory({
  userId,
  projectId,
  language,
  sourceCode,
  files,
}: UseStudioVersionHistoryParams) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [versions, setVersions] = useState<SandboxProjectVersionRow[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(
    null,
  );
  const [comparingSnapshot, setComparingSnapshot] =
    useState<SandboxProjectVersionRow | null>(null);
  const [diffFileIndex, setDiffFileIndex] = useState(0);

  const loadVersionHistory = useCallback(async () => {
    if (!projectId || !userId) {
      return;
    }
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setLoadingVersions(true);
    try {
      const items = await listSandboxProjectVersions(
        userId,
        projectId,
        20,
        client,
      );
      setVersions(items);
    } catch (err) {
      emitProblemToast(
        buildSandboxProblemDetails(
          err,
          translateForScreen("studio.versions.failed"),
        ),
      );
    } finally {
      setLoadingVersions(false);
    }
  }, [projectId, userId]);

  function toggleHistory() {
    setHistoryOpen((current) => {
      const next = !current;
      if (next) {
        void loadVersionHistory();
      } else {
        setComparingSnapshot(null);
      }
      return next;
    });
  }

  const versionDiffFiles = useMemo(() => {
    if (!comparingSnapshot) {
      return [];
    }
    return computeProjectVersionDiff(
      { language, sourceCode, files },
      comparingSnapshot,
    );
  }, [comparingSnapshot, sourceCode, files, language]);

  function openVersionDiff(snapshot: SandboxProjectVersionRow) {
    const diffs = computeProjectVersionDiff(
      { language, sourceCode, files },
      snapshot,
    );
    const firstChangedIdx = diffs.findIndex((item) => item.hasChanges);
    setComparingSnapshot(snapshot);
    setDiffFileIndex(firstChangedIdx >= 0 ? firstChangedIdx : 0);
  }

  return {
    historyOpen,
    setHistoryOpen,
    versions,
    loadingVersions,
    restoringVersionId,
    setRestoringVersionId,
    comparingSnapshot,
    setComparingSnapshot,
    diffFileIndex,
    setDiffFileIndex,
    loadVersionHistory,
    toggleHistory,
    versionDiffFiles,
    openVersionDiff,
  };
}

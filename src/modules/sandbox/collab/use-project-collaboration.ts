"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabaseClient } from "@/lib/supabase/client";
import {
  pickCollabUserColor,
  type CollabConnectionStatus,
  type CollabPresencePeer,
} from "@/modules/sandbox/collab/collab-schemas";
import { fetchCollabTopic } from "@/modules/sandbox/collab/collab-service";
import { CollabSession, type CollabBindings } from "@/modules/sandbox/collab/collab-session";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

export type { SandboxCollabEditorBinding } from "@/modules/sandbox/collab/collab-session";

export interface UseProjectCollaborationOptions {
  enabled: boolean;
  projectId: string | null;
  ownerId: string | null;
  userId: string | null;
  username: string;
  displayName: string;
  isOwner: boolean;
  activeTab: string;
  entryFile: string;
  /** Os arquivos da tela neste instante, não os da última renderização. */
  readLocalFiles: () => SandboxProjectFiles;
  onFiles: (files: SandboxProjectFiles, entry: string | null) => void;
  onOwnerSaved?: (info: { version: number; savedAt: string }) => void;
  onRevoked?: () => void;
  onLimitWarning?: (message: string) => void;
}

export interface UseProjectCollaborationResult {
  isActive: boolean;
  status: CollabConnectionStatus;
  peers: CollabPresencePeer[];
  ownerOnline: boolean;
  lastOwnerSavedVersion: number | null;
  bindings: CollabBindings | null;
  replaceFileText: (path: string, nextValue: string) => void;
  writeFiles: (files: SandboxProjectFiles) => void;
  hasUnsharedEdits: () => boolean;
  notifyOwnerSaved: (version: number) => void;
  notifyCollaboratorRevoked: (targetUserId: string) => void;
}

export function useProjectCollaboration({
  enabled,
  projectId,
  ownerId,
  userId,
  username,
  displayName,
  isOwner,
  activeTab,
  entryFile,
  readLocalFiles,
  onFiles,
  onOwnerSaved,
  onRevoked,
  onLimitWarning,
}: UseProjectCollaborationOptions): UseProjectCollaborationResult {
  const [status, setStatus] = useState<CollabConnectionStatus>("idle");
  const [peers, setPeers] = useState<CollabPresencePeer[]>([]);
  const [lastOwnerSavedVersion, setLastOwnerSavedVersion] = useState<number | null>(null);
  const [bindings, setBindings] = useState<CollabBindings | null>(null);
  const sessionRef = useRef<CollabSession | null>(null);

  const latest = { activeTab, entryFile, readLocalFiles, onFiles, onOwnerSaved, onRevoked, onLimitWarning };
  const latestRef = useRef(latest);
  useEffect(() => {
    latestRef.current = latest;
  });

  // Arquivo aberto, lista de arquivos e queda de rede ficam fora das dependências:
  // recriar a sessão por causa deles descartaria o que ainda não foi enviado.
  useEffect(() => {
    const client = getSupabaseClient();
    if (!enabled || !projectId || !userId || !client) {
      return;
    }
    const session = new CollabSession({
      client,
      projectId,
      ownerId: ownerId ?? undefined,
      resolveTopic: () => fetchCollabTopic(projectId, client),
      localPeer: {
        userId,
        username: username || "colega",
        displayName: displayName || username || "Estudante",
        color: pickCollabUserColor(userId),
        activeTab: latestRef.current.activeTab,
        isOwner,
      },
      readLocalFiles: () => latestRef.current.readLocalFiles(),
      readLocalEntry: () => latestRef.current.entryFile,
      onFiles: (files, entry) => latestRef.current.onFiles(files, entry),
      onBindings: setBindings,
      onStatusChange: setStatus,
      onPeersChange: setPeers,
      onOwnerSaved: (info) => {
        setLastOwnerSavedVersion(info.version);
        latestRef.current.onOwnerSaved?.(info);
      },
      onRevoked: () => latestRef.current.onRevoked?.(),
      onLimitWarning: (message) => latestRef.current.onLimitWarning?.(message),
    });
    sessionRef.current = session;
    session.connect();

    return () => {
      session.destroy();
      sessionRef.current = null;
      setPeers([]);
      setStatus("idle");
    };
  }, [displayName, enabled, isOwner, ownerId, projectId, userId, username]);

  useEffect(() => {
    sessionRef.current?.setActiveTab(activeTab);
  }, [activeTab]);

  useEffect(() => {
    sessionRef.current?.writeEntry(entryFile);
  }, [entryFile]);

  const replaceFileText = useCallback((path: string, nextValue: string) => {
    sessionRef.current?.replaceText(path, nextValue);
  }, []);

  const writeFiles = useCallback((files: SandboxProjectFiles) => {
    sessionRef.current?.writeFiles(files);
  }, []);

  const hasUnsharedEdits = useCallback(() => sessionRef.current?.hasUnsharedEdits() ?? false, []);

  const notifyOwnerSaved = useCallback((version: number) => {
    setLastOwnerSavedVersion(version);
    sessionRef.current?.broadcastOwnerSaved(version);
  }, []);

  const notifyCollaboratorRevoked = useCallback((targetUserId: string) => {
    sessionRef.current?.broadcastCollaboratorRevoked(targetUserId);
  }, []);

  const ownerOnline = useMemo(
    () => isOwner || peers.some((peer) => peer.isOwner),
    [isOwner, peers],
  );

  return {
    isActive: Boolean(enabled && bindings),
    status,
    peers,
    ownerOnline,
    lastOwnerSavedVersion,
    bindings,
    replaceFileText,
    writeFiles,
    hasUnsharedEdits,
    notifyOwnerSaved,
    notifyCollaboratorRevoked,
  };
}

import { useCallback, useState } from "react";
import type { CollabPresencePeer } from "@/modules/sandbox/collab/collab-schemas";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";

interface UseFollowPeerOptions {
  peers: CollabPresencePeer[];
  connected: boolean;
  files: SandboxProjectFiles;
  activeFile: string;
  onSelectFile: (path: string) => void;
}

/** Acompanha um colega: abre o arquivo em que ele está até a pessoa assumir o controle. */
export function useFollowPeer({
  peers,
  connected,
  files,
  activeFile,
  onSelectFile,
}: UseFollowPeerOptions) {
  const [followed, setFollowed] = useState<{ userId: string; tab: string } | null>(null);
  const peer = followed ? peers.find(({ userId }) => userId === followed.userId) : undefined;

  if (followed && !peer) {
    // Numa queda a lista esvazia por instantes: só para se a pessoa saiu mesmo.
    if (connected) setFollowed(null);
  } else if (followed && peer && peer.activeTab !== followed.tab) {
    setFollowed({ userId: peer.userId, tab: peer.activeTab });
    if (Object.hasOwn(files, peer.activeTab)) onSelectFile(peer.activeTab);
  } else if (followed && activeFile !== followed.tab && Object.hasOwn(files, followed.tab)) {
    // Quem segue abriu outro arquivo por conta própria.
    setFollowed(null);
  }

  const toggleFollow = useCallback(
    (userId: string) => {
      const target = peers.find((item) => item.userId === userId);
      if (!target || followed?.userId === userId) {
        setFollowed(null);
        return;
      }
      setFollowed({ userId, tab: target.activeTab });
      if (Object.hasOwn(files, target.activeTab)) onSelectFile(target.activeTab);
    },
    [files, followed, onSelectFile, peers],
  );
  const stopFollowing = useCallback(() => setFollowed(null), []);

  return { followedUserId: followed?.userId ?? null, toggleFollow, stopFollowing };
}

import { z } from "zod";
import type {
  PublicProfileRow,
  SandboxProjectCollaboratorRow,
  SandboxProjectRow,
} from "@/lib/supabase/database.types";

export const MAX_COLLABORATORS_PER_PROJECT = 4;
export const MAX_COLLAB_SESSION_USERS = MAX_COLLABORATORS_PER_PROJECT + 1;
export const MAX_COLLAB_DOC_LENGTH = 200_000;
export const MAX_INCREMENTAL_PAYLOAD_BYTES = 64 * 1024;
export const MAX_SYNC_PAYLOAD_BYTES = 260 * 1024;
export const OUTBOUND_UPDATE_COALESCE_MS = 50;
export const OUTBOUND_AWARENESS_THROTTLE_MS = 100;
export const MAX_OUTBOUND_UPDATES_PER_SEC = 15;
export const MAX_OUTBOUND_AWARENESS_PER_SEC = 10;
export const MAX_INBOUND_EVENTS_PER_SEC_PER_PEER = 30;
export const INITIAL_SYNC_WAIT_MS = 500;
/** Com alguém na sala, espera o documento dessa pessoa antes de criar outro. */
export const PEER_SYNC_GIVE_UP_MS = 8_000;
export const ACK_DELAYS_MS = [1_000, 5_000] as const;
/** Ao recomeçar, cada pessoa reaplica na sua vez e vê o que a anterior já devolveu. */
export const RESTART_TURN_MS = 1_500;
export const ROOM_CHECK_DELAY_MS = 2_000;
export const MISSING_UPDATES_RETRY_MS = 400;
export const MISSING_UPDATES_MAX_RETRIES = 8;

export const COLLAB_CHANNEL_PREFIX = "codit:collab:";

export function buildCollabChannelTopic(projectId: string): string {
  return `${COLLAB_CHANNEL_PREFIX}${projectId}`;
}

export const COLLAB_USER_COLORS = [
  "#F59E0B", // amber
  "#10B981", // emerald
  "#38BDF8", // sky
  "#A78BFA", // violet
  "#FB7185", // rose
  "#F97316", // orange
  "#2DD4BF", // teal
  "#60A5FA", // blue
] as const;

export function pickCollabUserColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return COLLAB_USER_COLORS[hash % COLLAB_USER_COLORS.length] ?? "#F59E0B";
}

export const collabUuidSchema = z
  .string()
  .trim()
  .uuid("Identificador inválido.");

export const inviteCollaboratorSchema = z.object({
  projectId: collabUuidSchema,
  friendId: collabUuidSchema,
});

export const respondCollaboratorInviteSchema = z.object({
  projectId: collabUuidSchema,
  accept: z.boolean(),
});

export const removeCollaboratorSchema = z.object({
  projectId: collabUuidSchema,
  targetUserId: collabUuidSchema.optional(),
});

export interface ProjectCollaboratorWithProfile {
  membership: SandboxProjectCollaboratorRow;
  profile: PublicProfileRow | null;
}

export interface SharedProjectListItem {
  membership: SandboxProjectCollaboratorRow;
  project: SandboxProjectRow | null;
  ownerProfile: PublicProfileRow | null;
}

export interface CollabPresencePeer {
  userId: string;
  username: string;
  displayName: string;
  color: string;
  activeTab: string;
  isOwner: boolean;
  joinedAt: string;
  /** Já tem o documento da sessão. Ausente em versões antigas do aplicativo. */
  hasDoc?: boolean;
}

export type CollabConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error"
  | "revoked";

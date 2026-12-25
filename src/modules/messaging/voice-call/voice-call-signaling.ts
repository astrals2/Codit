import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  MAX_GROUP_MEMBERS,
  type CallSignalEnvelope,
} from "@/modules/messaging/messaging-schemas";
import { uuidSchema } from "@/modules/social/social-schemas";
import {
  PENDING_SIGNAL_MAX_PER_SESSION,
  PENDING_SIGNAL_TTL_MS,
  SIGNAL_SEND_MAX_ATTEMPTS,
  type CallParticipantPresence,
} from "@/modules/messaging/voice-call/voice-call-types";

export class PendingSignalBuffer {
  private readonly queues = new Map<
    string,
    Array<{ payload: unknown; receivedAt: number }>
  >();

  enqueue(key: string, payload: unknown, now = Date.now()): void {
    const queue = (this.queues.get(key) ?? []).filter(
      (item) => now - item.receivedAt < PENDING_SIGNAL_TTL_MS,
    );
    queue.push({ payload, receivedAt: now });
    if (queue.length > PENDING_SIGNAL_MAX_PER_SESSION) {
      queue.splice(0, queue.length - PENDING_SIGNAL_MAX_PER_SESSION);
    }
    this.queues.set(key, queue);
  }

  drain(key: string, now = Date.now()): unknown[] {
    const queue = this.queues.get(key);
    if (!queue || queue.length === 0) {
      return [];
    }
    this.queues.delete(key);
    return queue
      .filter((item) => now - item.receivedAt < PENDING_SIGNAL_TTL_MS)
      .map((item) => item.payload);
  }

  clear(): void {
    this.queues.clear();
  }
}

export function createCallRealtimeChannel(
  client: CoditSupabaseClient,
  conversationId: string,
  localUserId: string,
): RealtimeChannel {
  return client.channel(`codit:call:${conversationId}`, {
    config: {
      private: true,
      broadcast: { self: false, ack: true },
      presence: { key: localUserId, enabled: true },
    },
  });
}

export const CALL_DECLINED_EVENT = "call:declined";

export interface CallDecline {
  userId: string;
  callId: string | null;
}

export function parseCallDecline(payload: unknown): CallDecline | null {
  const raw = payload as Partial<CallDecline> | null;
  return typeof raw?.userId === "string"
    ? {
        userId: raw.userId,
        callId: typeof raw.callId === "string" ? raw.callId : null,
      }
    : null;
}

export async function sendCallSignalWithRetry(
  getChannel: () => RealtimeChannel | null,
  isDisposed: () => boolean,
  signal: CallSignalEnvelope,
): Promise<boolean> {
  for (let attempt = 1; attempt <= SIGNAL_SEND_MAX_ATTEMPTS; attempt += 1) {
    const channel = getChannel();
    // hangup precisa sair mesmo com a sessão já encerrada (leaveCall).
    if (!channel || (isDisposed() && signal.kind !== "hangup")) {
      return true;
    }
    try {
      const result = await channel.send({
        type: "broadcast",
        event: "webrtc:signal",
        payload: signal,
      });
      if (result === "ok") {
        return true;
      }
    } catch {
      // Tenta de novo abaixo.
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
  }
  return false;
}

/**
 * A mesma conta pode aparecer com duas sessões (outro aparelho, app que caiu e
 * voltou). Vale a que entrou por último; quem desligou não conta mais.
 */
export function pickCurrentSession(
  entries: ReadonlyArray<CallParticipantPresence>,
  endedSessionIds?: ReadonlySet<string>,
): CallParticipantPresence | undefined {
  let current: CallParticipantPresence | undefined;
  for (const entry of entries) {
    if (endedSessionIds?.has(entry.sessionId)) {
      continue;
    }
    if (!current || (entry.joinedAt ?? "") >= (current.joinedAt ?? "")) {
      current = entry;
    }
  }
  return current;
}

export function parsePresenceEntries(
  rawState: Record<string, CallParticipantPresence[]>,
  localEntry: CallParticipantPresence,
  allowedMemberIds: ReadonlySet<string>,
): {
  nextParticipants: Map<string, CallParticipantPresence>;
  activeRemoteIds: Set<string>;
} {
  const nextParticipants = new Map<string, CallParticipantPresence>();
  nextParticipants.set(localEntry.userId, localEntry);
  const activeRemoteIds = new Set<string>();

  for (const [key, presences] of Object.entries(rawState)) {
    const latest = pickCurrentSession(presences);
    if (!latest) {
      continue;
    }

    if (!uuidSchema.safeParse(key).success) {
      continue;
    }
    if (latest.userId && latest.userId !== key) {
      continue;
    }

    const candidateUserId = key;
    const remoteSessionId =
      typeof latest.sessionId === "string" ? latest.sessionId.trim() : "";
    if (
      !remoteSessionId ||
      candidateUserId === localEntry.userId ||
      !allowedMemberIds.has(candidateUserId)
    ) {
      continue;
    }

    if (nextParticipants.size >= MAX_GROUP_MEMBERS) {
      break;
    }

    const normalized: CallParticipantPresence = {
      userId: candidateUserId,
      username: latest.username || "codit",
      fullName: latest.fullName || "Amigo no Codit",
      avatarUrl: latest.avatarUrl ?? null,
      sessionId: remoteSessionId,
      muted: Boolean(latest.muted),
      deafened: Boolean(latest.deafened),
      cameraEnabled: Boolean(latest.cameraEnabled),
      screenSharing: Boolean(latest.screenSharing),
      cameraStreamId: latest.cameraStreamId ?? null,
      screenStreamId: latest.screenStreamId ?? null,
      joinedAt: latest.joinedAt || new Date().toISOString(),
    };

    nextParticipants.set(candidateUserId, normalized);
    activeRemoteIds.add(candidateUserId);
  }

  return { nextParticipants, activeRemoteIds };
}

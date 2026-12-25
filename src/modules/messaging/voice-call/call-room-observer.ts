"use client";

// Quem está em chamada em cada conversa, sem precisar entrar nela. A presença do
// canal da chamada já existia, mas só quem estava dentro a lia: quem chegava
// depois não via a ligação em andamento e tocava de novo para todo mundo.

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import {
  getSupabaseClient,
  type CoditSupabaseClient,
} from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import {
  CALL_DECLINED_EVENT,
  createCallRealtimeChannel,
  parseCallDecline,
  pickCurrentSession,
  type CallDecline,
} from "@/modules/messaging/voice-call/voice-call-signaling";
import type { CallParticipantPresence } from "@/modules/messaging/voice-call/voice-call-types";
import type { RealtimeChannel } from "@supabase/supabase-js";

/** A lista reordena a cada mensagem: espera antes de fechar para não reabrir. */
const RELEASE_DELAY_MS = 3_000;
const JOIN_TIMEOUT_MS = 5_000;

export interface CallRoom {
  /** A lista já chegou do servidor (vazia ou não). */
  known: boolean;
  participants: ReadonlyArray<CallParticipantPresence>;
}

export interface CallRoomObserver {
  /** Conta em uso: sem ela nada é observado, e a troca apaga o que havia. */
  setViewer: (userId: string | null) => void;
  watch: (conversationId: string) => () => void;
  /** A própria chamada vai usar o canal da conversa; devolve como retomar. */
  suspend: (conversationId: string) => () => void;
  getRoom: (conversationId: string) => CallRoom;
  subscribe: (listener: () => void) => () => void;
  decline: (conversationId: string, callId: string | null) => Promise<void>;
  onDeclined: (
    listener: (conversationId: string, decline: CallDecline) => void,
  ) => () => void;
}

const UNKNOWN_ROOM: CallRoom = { known: false, participants: [] };

interface WatchedRoom {
  watchers: number;
  room: CallRoom;
  channel: RealtimeChannel | null;
  close: (() => void) | null;
  releaseTimer: ReturnType<typeof setTimeout> | null;
}

function readParticipants(channel: RealtimeChannel): CallParticipantPresence[] {
  const state = channel.presenceState<CallParticipantPresence>();
  return Object.entries(state)
    .flatMap(([userId, entries]) => {
      const current = pickCurrentSession(entries);
      return current?.sessionId && current.userId === userId ? [current] : [];
    })
    .sort((a, b) => (a.joinedAt ?? "").localeCompare(b.joinedAt ?? ""));
}

function hasSameParticipants(
  before: ReadonlyArray<CallParticipantPresence>,
  after: ReadonlyArray<CallParticipantPresence>,
): boolean {
  return (
    before.length === after.length &&
    before.every((entry, index) => entry.sessionId === after[index]?.sessionId)
  );
}

export function createCallRoomObserver(
  resolveClient: () => CoditSupabaseClient | null,
): CallRoomObserver {
  const rooms = new Map<string, WatchedRoom>();
  const suspended = new Map<string, number>();
  const listeners = new Set<() => void>();
  const declineListeners = new Set<
    (conversationId: string, decline: CallDecline) => void
  >();
  let viewerId: string | null = null;

  const setRoom = (entry: WatchedRoom, room: CallRoom) => {
    if (
      entry.room.known === room.known &&
      hasSameParticipants(entry.room.participants, room.participants)
    ) {
      return;
    }
    entry.room = room;
    listeners.forEach((listener) => listener());
  };

  const closeRoom = (entry: WatchedRoom) => {
    entry.close?.();
    entry.close = null;
    entry.channel = null;
    setRoom(entry, UNKNOWN_ROOM);
  };

  const syncRoom = (conversationId: string) => {
    const entry = rooms.get(conversationId);
    if (!entry) {
      return;
    }
    const client = resolveClient();
    const observerId = viewerId;
    if (!client || !observerId || suspended.has(conversationId)) {
      closeRoom(entry);
      return;
    }
    entry.close ??= openResilientChannel(client, () => {
      const channel = createCallRealtimeChannel(
        client,
        conversationId,
        observerId,
      );
      entry.channel = channel;
      return channel
        .on("presence", { event: "sync" }, () =>
          setRoom(entry, {
            known: true,
            participants: readParticipants(channel),
          }),
        )
        .on("broadcast", { event: CALL_DECLINED_EVENT }, (event) => {
          const decline = parseCallDecline(event?.payload);
          if (decline) {
            declineListeners.forEach((listener) =>
              listener(conversationId, decline),
            );
          }
        });
    });
  };

  const whenKnown = (conversationId: string) =>
    new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        listeners.delete(check);
        resolve();
      };
      const check = () => {
        if (rooms.get(conversationId)?.room.known) {
          finish();
        }
      };
      const timer = setTimeout(finish, JOIN_TIMEOUT_MS);
      listeners.add(check);
      check();
    });

  const observer: CallRoomObserver = {
    setViewer(userId) {
      if (userId === viewerId) {
        return;
      }
      viewerId = userId;
      for (const [conversationId, entry] of rooms) {
        closeRoom(entry);
        syncRoom(conversationId);
      }
    },

    watch(conversationId) {
      let entry = rooms.get(conversationId);
      if (!entry) {
        entry = {
          watchers: 0,
          room: UNKNOWN_ROOM,
          channel: null,
          close: null,
          releaseTimer: null,
        };
        rooms.set(conversationId, entry);
      }
      const room = entry;
      room.watchers += 1;
      if (room.releaseTimer !== null) {
        clearTimeout(room.releaseTimer);
        room.releaseTimer = null;
      }
      syncRoom(conversationId);

      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        room.watchers -= 1;
        if (room.watchers === 0) {
          room.releaseTimer = setTimeout(() => {
            room.releaseTimer = null;
            closeRoom(room);
            rooms.delete(conversationId);
          }, RELEASE_DELAY_MS);
        }
      };
    },

    suspend(conversationId) {
      suspended.set(conversationId, (suspended.get(conversationId) ?? 0) + 1);
      syncRoom(conversationId);
      let resumed = false;
      return () => {
        if (resumed) {
          return;
        }
        resumed = true;
        const remaining = (suspended.get(conversationId) ?? 1) - 1;
        if (remaining > 0) {
          suspended.set(conversationId, remaining);
          return;
        }
        suspended.delete(conversationId);
        syncRoom(conversationId);
      };
    },

    getRoom: (conversationId) =>
      rooms.get(conversationId)?.room ?? UNKNOWN_ROOM,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async decline(conversationId, callId) {
      if (!viewerId) {
        return;
      }
      // Recusar pela notificação pode vir antes de a página saber da chamada.
      const release = observer.watch(conversationId);
      await whenKnown(conversationId);
      await rooms
        .get(conversationId)
        ?.channel?.send({
          type: "broadcast",
          event: CALL_DECLINED_EVENT,
          payload: { userId: viewerId, callId } satisfies CallDecline,
        })
        .catch(() => undefined);
      release();
    },

    onDeclined(listener) {
      declineListeners.add(listener);
      return () => declineListeners.delete(listener);
    },
  };
  return observer;
}

export const callRooms = createCallRoomObserver(getSupabaseClient);

/** Observa as chamadas dessas conversas enquanto o componente estiver na tela. */
export function useWatchCallRooms(
  conversationIds: ReadonlyArray<string>,
): void {
  const key = [...new Set(conversationIds)].sort().join(",");
  useEffect(() => {
    const releases = key ? key.split(",").map((id) => callRooms.watch(id)) : [];
    return () => releases.forEach((release) => release());
  }, [key]);
}

/** Ids de quem está em chamada na conversa, restritos aos membros dela. */
export function useCallRoomMemberIds(
  conversationId: string | null,
  memberIds: ReadonlyArray<string>,
): string[] {
  const getSnapshot = useCallback(
    () => (conversationId ? callRooms.getRoom(conversationId) : UNKNOWN_ROOM),
    [conversationId],
  );
  const room = useSyncExternalStore(
    callRooms.subscribe,
    getSnapshot,
    () => UNKNOWN_ROOM,
  );
  const memberKey = memberIds.join(",");
  return useMemo(() => {
    const members = new Set(memberKey.split(","));
    return room.participants
      .map((entry) => entry.userId)
      .filter((userId) => members.has(userId));
  }, [memberKey, room]);
}

/** "Ana e Bia estão em chamada" */
export function describeCallRoom(names: ReadonlyArray<string>): string {
  const [first = "Alguém", second] = names;
  if (!second) {
    return `${first} está em chamada`;
  }
  return names.length === 2
    ? `${first} e ${second} estão em chamada`
    : `${first}, ${second} e mais ${names.length - 2} estão em chamada`;
}

// Enquanto uma chamada toca neste aparelho, a sala diz se ainda faz sentido
// tocar: a pessoa pode ter atendido ou recusado em outro aparelho, e quem ligou
// pode ter desistido sem o aviso do servidor chegar.

import type { CallRoomObserver } from "@/modules/messaging/voice-call/call-room-observer";

/** Quem ligou pode sumir por uma oscilação de rede e voltar em seguida. */
const EMPTY_ROOM_GRACE_MS = 5_000;

export function watchRingingCall({
  rooms,
  conversationId,
  userId,
  onEnded,
}: {
  rooms: CallRoomObserver;
  conversationId: string;
  userId: string;
  onEnded: () => void;
}): () => void {
  let hadCompany = false;
  let emptyTimer: ReturnType<typeof setTimeout> | null = null;

  const clearEmptyTimer = () => {
    if (emptyTimer !== null) {
      clearTimeout(emptyTimer);
      emptyTimer = null;
    }
  };

  const release = rooms.watch(conversationId);
  const stopListening = rooms.subscribe(() => evaluate());
  const stopDeclines = rooms.onDeclined((declinedConversationId, decline) => {
    if (
      declinedConversationId === conversationId &&
      decline.userId === userId
    ) {
      finish();
    }
  });

  function stop() {
    clearEmptyTimer();
    stopListening();
    stopDeclines();
    release();
  }

  function finish() {
    stop();
    onEnded();
  }

  function evaluate() {
    const { known, participants } = rooms.getRoom(conversationId);
    if (!known) {
      return;
    }
    if (participants.some((entry) => entry.userId === userId)) {
      finish();
      return;
    }
    if (participants.length > 0) {
      hadCompany = true;
      clearEmptyTimer();
    } else if (hadCompany) {
      emptyTimer ??= setTimeout(finish, EMPTY_ROOM_GRACE_MS);
    }
  }

  evaluate();
  return stop;
}

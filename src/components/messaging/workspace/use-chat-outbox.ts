"use client";

import { useEffect, useState } from "react";
import {
  readChatOutbox,
  subscribeChatOutbox,
  type ChatOutboxItem,
} from "@/modules/messaging/chat-outbox";

/** Mensagens deste aparelho que ainda esperam conexão (quem envia é o `ChatOutboxSync`). */
export function useChatOutbox(userId: string | null): ChatOutboxItem[] {
  const [outbox, setOutbox] = useState<ChatOutboxItem[]>([]);

  useEffect(() => {
    const read = () => setOutbox(userId ? readChatOutbox(userId) : []);
    void Promise.resolve().then(read);
    return subscribeChatOutbox(read);
  }, [userId]);

  return outbox;
}

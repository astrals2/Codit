import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { openResilientChannel } from "@/lib/supabase/resilient-channel";
import {
  COMPANION_EVENT,
  companionSignalSchema,
  type CompanionSignal,
} from "@/modules/messaging/companion/companion-protocol";

const SEND_ATTEMPTS = 3;

export interface CompanionChannel {
  send(signal: CompanionSignal): Promise<void>;
  close(): void;
}

/** Canal privado do pareamento. O servidor só deixa entrar a conta dona da sessão. */
export function openCompanionChannel(params: {
  client: CoditSupabaseClient;
  sessionId: string;
  self: "guest" | "host";
  onSignal: (signal: CompanionSignal) => void;
  onReady: () => void;
}): CompanionChannel {
  const { client, sessionId, self, onSignal, onReady } = params;
  let channel: RealtimeChannel | null = null;
  let closed = false;

  const closeChannel = openResilientChannel(
    client,
    () =>
      (channel = client
        .channel(`codit:companion:${sessionId}`, {
          config: { private: true, broadcast: { self: false, ack: true } },
        })
        .on("broadcast", { event: COMPANION_EVENT }, (event) => {
          const parsed = companionSignalSchema.safeParse(event?.payload);
          if (!closed && parsed.success && parsed.data.from !== self) {
            onSignal(parsed.data);
          }
        })),
    {
      onStatus: (status) => {
        if (!closed && status === "SUBSCRIBED") {
          onReady();
        }
      },
    },
  );

  return {
    async send(signal) {
      for (let attempt = 1; attempt <= SEND_ATTEMPTS && channel; attempt += 1) {
        try {
          const result = await channel.send({
            type: "broadcast",
            event: COMPANION_EVENT,
            payload: signal,
          });
          if (result === "ok") {
            return;
          }
        } catch {
          // Tenta de novo abaixo.
        }
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      }
    },
    close() {
      closed = true;
      channel = null;
      closeChannel();
    },
  };
}

// O realtime-js reentra sozinho quando a rede cai, mas não quando o servidor
// encerra o canal (sessão vencida durante a suspensão do aparelho, reinício do
// Realtime): o canal morria em silêncio e chamadas e avisos paravam de chegar.

import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";

const REOPEN_DELAYS_MS = [1_000, 2_000, 5_000, 10_000];

export type ChannelStatus = Parameters<
  NonNullable<Parameters<RealtimeChannel["subscribe"]>[0]>
>[0];

interface ResilientChannelHandlers {
  onStatus?: (status: ChannelStatus) => void;
  /** Voltou depois de uma queda: o que aconteceu nesse meio-tempo se perdeu. */
  onResume?: () => void;
}

/**
 * Assina o canal criado por `build` (já com os `.on()`) e o recria se o servidor
 * o encerrar. Devolve a função que fecha de vez e libera o tópico na hora.
 */
export function openResilientChannel(
  client: CoditSupabaseClient,
  build: () => RealtimeChannel,
  { onStatus, onResume }: ResilientChannelHandlers = {},
): () => void {
  let current: RealtimeChannel | null = null;
  let reopenTimer: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;
  let wasSubscribed = false;

  const open = () => {
    reopenTimer = null;
    const channel = build();
    current = channel;
    channel.subscribe((status) => {
      if (current !== channel) {
        return;
      }
      if (status === "SUBSCRIBED") {
        attempts = 0;
      } else if (status === "CLOSED") {
        current = null;
        reopenTimer = setTimeout(
          open,
          REOPEN_DELAYS_MS[Math.min(attempts, REOPEN_DELAYS_MS.length - 1)],
        );
        attempts += 1;
      }
      onStatus?.(status);
      if (status === "SUBSCRIBED") {
        if (wasSubscribed) {
          onResume?.();
        }
        wasSubscribed = true;
      }
    });
  };

  open();
  return () => {
    if (reopenTimer !== null) {
      clearTimeout(reopenTimer);
      reopenTimer = null;
    }
    // Canal já encerrado saiu da lista: removê-lo de novo apagaria, pelo tópico,
    // um canal mais novo.
    const channel = current;
    current = null;
    if (channel) {
      void client.removeChannel(channel);
    }
  };
}

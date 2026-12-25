import { describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  buildCallSessionSummaryPayload,
  buildFallbackPeerDiagnostics,
} from "@/modules/messaging/voice-call/voice-call-diagnostics";
import { settleBeforeRollback } from "@/modules/messaging/voice-call/voice-call-peer-mesh";
import {
  createCallRealtimeChannel,
  parsePresenceEntries,
  PendingSignalBuffer,
} from "@/modules/messaging/voice-call/voice-call-signaling";
import {
  PENDING_SIGNAL_TTL_MS,
  type CallParticipantPresence,
  type PeerConnectionEntry,
} from "@/modules/messaging/voice-call/voice-call-types";

const LOCAL_ID = "11111111-1111-4111-8111-111111111111";
const REMOTE_ID = "22222222-2222-4222-8222-222222222222";
const BLOCKED_ID = "33333333-3333-4333-8333-333333333333";

describe("voice-call modular helpers", () => {
  it("enqueues and drains pending signals FIFO respecting TTL", () => {
    const buffer = new PendingSignalBuffer();
    buffer.enqueue("peer:s1", { step: 1 }, 1_000);
    buffer.enqueue("peer:s1", { step: 2 }, 2_000);

    expect(buffer.drain("peer:s1", 5_000)).toEqual([{ step: 1 }, { step: 2 }]);
    expect(buffer.drain("peer:s1", 5_000)).toEqual([]);

    buffer.enqueue("peer:s2", { stale: true }, 1_000);
    expect(buffer.drain("peer:s2", 1_000 + PENDING_SIGNAL_TTL_MS + 1)).toEqual(
      [],
    );
  });

  it("creates call realtime channel with private: true", () => {
    const channelSpy = vi.fn().mockReturnValue({});
    const fakeClient = {
      channel: channelSpy,
    } as unknown as CoditSupabaseClient;

    createCallRealtimeChannel(fakeClient, "conv-123", LOCAL_ID);

    expect(channelSpy).toHaveBeenCalledWith("codit:call:conv-123", {
      config: {
        private: true,
        broadcast: { self: false, ack: true },
        presence: { key: LOCAL_ID, enabled: true },
      },
    });
  });

  it("filters presence entries to allowed members with valid UUIDs", () => {
    const localEntry: CallParticipantPresence = {
      userId: LOCAL_ID,
      username: "local",
      fullName: "Local",
      avatarUrl: null,
      sessionId: "s-local",
      muted: false,
      deafened: false,
      cameraEnabled: false,
      screenSharing: false,
      joinedAt: "2026-12-03T10:00:00.000Z",
    };

    const { nextParticipants, activeRemoteIds } = parsePresenceEntries(
      {
        [REMOTE_ID]: [
          {
            userId: REMOTE_ID,
            username: "rem",
            fullName: "Remoto",
            avatarUrl: null,
            sessionId: "s-rem",
            muted: true,
            deafened: false,
            cameraEnabled: false,
            screenSharing: false,
            joinedAt: "2026-12-03T10:00:01.000Z",
          },
        ],
        [BLOCKED_ID]: [
          {
            userId: BLOCKED_ID,
            username: "blocked",
            fullName: "Bloqueado",
            avatarUrl: null,
            sessionId: "s-blk",
            muted: false,
            deafened: false,
            cameraEnabled: false,
            screenSharing: false,
            joinedAt: "2026-12-03T10:00:02.000Z",
          },
        ],
        "not-a-uuid": [
          {
            userId: "not-a-uuid",
            username: "bad",
            fullName: "Bad",
            avatarUrl: null,
            sessionId: "s-bad",
            muted: false,
            deafened: false,
            cameraEnabled: false,
            screenSharing: false,
            joinedAt: "2026-12-03T10:00:03.000Z",
          },
        ],
      },
      localEntry,
      new Set([LOCAL_ID, REMOTE_ID]),
    );

    expect(activeRemoteIds.has(REMOTE_ID)).toBe(true);
    expect(activeRemoteIds.has(BLOCKED_ID)).toBe(false);
    expect(nextParticipants.size).toBe(2);
  });

  it("aggregates call session summary payload accurately", () => {
    const fallback = buildFallbackPeerDiagnostics({
      remoteUserId: REMOTE_ID,
      remoteLabel: "Remoto",
      iceConnectionState: "connected",
      connectionState: "connected",
      connectMs: 420,
    });

    const summary = buildCallSessionSummaryPayload({
      isGroup: false,
      maxPeers: 1,
      connectedPeers: 1,
      failedPeers: 0,
      startedAt: Date.now() - 5_000,
      iceServers: [{ urls: "turns:turn.example.com:443" }],
      turnFetchStatus: "ok",
      turnServerCount: 1,
      snapshots: [
        {
          ...fallback,
          candidateType: "relay",
          usingTurn: true,
          relayProtocol: "tls",
          rttMs: 85,
          packetLossPct: 0.4,
          jitterMs: 6.2,
        },
      ],
      watchdogRestarts: 0,
      watchdogExhausted: 0,
      signalSendFailures: 0,
      signalingErrors: 0,
      cameraUsed: true,
      screenShareUsed: false,
    });

    expect(summary.hasTurnConfigured).toBe(true);
    expect(summary.anyUsingTurn).toBe(true);
    expect(summary.relayPeerCount).toBe(1);
    expect(summary.relayProtocols).toEqual(["tls"]);
    expect(summary.avgConnectMs).toBe(420);
    expect(summary.maxRttMs).toBe(85);
    expect(summary.cameraUsed).toBe(true);
  });

  it("não espera para sempre pela oferta de uma conexão já fechada", async () => {
    const pc = { signalingState: "stable" };
    const entry = {
      pc,
      makingOffer: true,
      offeredAt: 0,
      routeFoundAt: 0,
      isRollingBack: false,
    } as unknown as PeerConnectionEntry;
    const settled = settleBeforeRollback(entry);
    expect(entry.isRollingBack).toBe(true);

    // Fechada no meio, a oferta nunca responde e `makingOffer` não volta atrás.
    pc.signalingState = "closed";
    await settled;
    expect(entry.isRollingBack).toBe(false);
  });
});

import * as Y from "yjs";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import {
  openResilientChannel,
  type ChannelStatus,
} from "@/lib/supabase/resilient-channel";
import {
  buildCollabChannelTopic,
  INITIAL_SYNC_WAIT_MS,
  MAX_COLLAB_DOC_LENGTH,
  MAX_COLLAB_SESSION_USERS,
  MAX_INBOUND_EVENTS_PER_SEC_PER_PEER,
  MAX_INCREMENTAL_PAYLOAD_BYTES,
  MAX_OUTBOUND_AWARENESS_PER_SEC,
  MAX_OUTBOUND_UPDATES_PER_SEC,
  MAX_SYNC_PAYLOAD_BYTES,
  OUTBOUND_AWARENESS_THROTTLE_MS,
  OUTBOUND_UPDATE_COALESCE_MS,
  type CollabConnectionStatus,
  type CollabPresencePeer,
} from "@/modules/sandbox/collab/collab-schemas";

export const YJS_REMOTE_ORIGIN = "codit-collab-remote";
export const YJS_SEED_ORIGIN = "codit-collab-seed";

export function encodeUint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function decodeBase64ToUint8(base64: string): Uint8Array | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function getYDocTotalTextLength(doc: Y.Doc, keys: readonly string[]): number {
  let total = 0;
  for (const key of keys) {
    total += doc.getText(key).length;
  }
  return total;
}

class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];

  constructor(
    private readonly maxPerSecond: number,
    private readonly nowFn: () => number = () => Date.now(),
  ) {}

  tryConsume(): boolean {
    const now = this.nowFn();
    const cutoff = now - 1000;
    while (this.timestamps.length > 0 && this.timestamps[0]! < cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxPerSecond) {
      return false;
    }
    this.timestamps.push(now);
    return true;
  }
}

export interface SupabaseYjsProviderOptions {
  client: CoditSupabaseClient;
  projectId: string;
  doc: Y.Doc;
  awareness: Awareness;
  fileKeys: readonly string[];
  localPeer: Omit<CollabPresencePeer, "joinedAt">;
  initialSeedValues?: Record<string, string>;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPresencePeer[]) => void;
  onOwnerSaved?: (info: { version: number; savedAt: string }) => void;
  onRevoked?: () => void;
  onLimitWarning?: (message: string) => void;
}

export class SupabaseYjsProvider {
  private readonly client: CoditSupabaseClient;
  private readonly projectId: string;
  private readonly doc: Y.Doc;
  private readonly awareness: Awareness;
  private readonly fileKeys: readonly string[];
  private localPeer: CollabPresencePeer;
  private readonly initialSeedValues?: Record<string, string>;
  private readonly onStatusChange?: (status: CollabConnectionStatus) => void;
  private readonly onPeersChange?: (peers: CollabPresencePeer[]) => void;
  private readonly onOwnerSaved?: (info: { version: number; savedAt: string }) => void;
  private readonly onRevoked?: () => void;
  private readonly onLimitWarning?: (message: string) => void;

  private channel: RealtimeChannel | null = null;
  private closeChannel: () => void = () => {};
  private status: CollabConnectionStatus = "idle";
  private destroyed = false;
  private hasSubscribedOnce = false;
  private receivedRemoteSync = false;

  private pendingUpdates: Uint8Array[] = [];
  private updateFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private awarenessFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private seedTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingAwarenessClients = new Set<number>();

  private readonly outboundUpdateLimiter = new SlidingWindowRateLimiter(
    MAX_OUTBOUND_UPDATES_PER_SEC,
  );
  private readonly outboundAwarenessLimiter = new SlidingWindowRateLimiter(
    MAX_OUTBOUND_AWARENESS_PER_SEC,
  );
  private readonly inboundLimiters = new Map<string, SlidingWindowRateLimiter>();

  constructor(options: SupabaseYjsProviderOptions) {
    this.client = options.client;
    this.projectId = options.projectId;
    this.doc = options.doc;
    this.awareness = options.awareness;
    this.fileKeys = options.fileKeys;
    this.localPeer = {
      ...options.localPeer,
      joinedAt: new Date().toISOString(),
    };
    this.initialSeedValues = options.initialSeedValues;
    this.onStatusChange = options.onStatusChange;
    this.onPeersChange = options.onPeersChange;
    this.onOwnerSaved = options.onOwnerSaved;
    this.onRevoked = options.onRevoked;
    this.onLimitWarning = options.onLimitWarning;

    this.awareness.setLocalStateField("user", {
      name: this.localPeer.displayName,
      color: this.localPeer.color,
      colorLight: `${this.localPeer.color}33`,
      userId: this.localPeer.userId,
      activeTab: this.localPeer.activeTab,
    });
  }

  getStatus(): CollabConnectionStatus {
    return this.status;
  }

  private setStatus(next: CollabConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    this.onStatusChange?.(next);
  }

  connect(): void {
    if (this.destroyed || this.channel) {
      return;
    }

    this.setStatus("connecting");
    this.doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);

    this.closeChannel = openResilientChannel(
      this.client,
      () => (this.channel = this.createChannel()),
      { onStatus: (status) => this.handleChannelStatus(status) },
    );
  }

  private createChannel(): RealtimeChannel {
    const topic = buildCollabChannelTopic(this.projectId);
    const channel = this.client.channel(topic, {
      config: {
        private: true,
        broadcast: { self: false },
        presence: { key: this.localPeer.userId },
      },
    });

    return channel
      .on("broadcast", { event: "yjs:sync-step1" }, ({ payload }) => {
        this.handleInboundSyncStep1(payload);
      })
      .on("broadcast", { event: "yjs:sync-step2" }, ({ payload }) => {
        this.handleInboundSyncStep2(payload);
      })
      .on("broadcast", { event: "yjs:update" }, ({ payload }) => {
        this.handleInboundUpdate(payload);
      })
      .on("broadcast", { event: "yjs:awareness" }, ({ payload }) => {
        this.handleInboundAwareness(payload);
      })
      .on("broadcast", { event: "collab:saved" }, ({ payload }) => {
        this.handleInboundOwnerSaved(payload);
      })
      .on("broadcast", { event: "collab:revoked" }, ({ payload }) => {
        this.handleInboundRevoked(payload);
      })
      .on("presence", { event: "sync" }, () => {
        this.emitPresencePeers();
      })
      .on("presence", { event: "join" }, () => {
        this.emitPresencePeers();
      })
      .on("presence", { event: "leave" }, () => {
        this.emitPresencePeers();
      });
  }

  private handleChannelStatus(status: ChannelStatus): void {
    if (this.destroyed) {
      return;
    }

    if (status === "SUBSCRIBED") {
      this.hasSubscribedOnce = true;
      this.setStatus("connected");
      void this.channel?.track(this.localPeer);
      this.sendSyncStep1();
      this.broadcastLocalAwarenessNow();
      this.scheduleInitialSeedIfNeeded();
      this.flushPendingUpdates();
      return;
    }

    this.setStatus(
      this.hasSubscribedOnce || status === "CLOSED" ? "reconnecting" : "error",
    );
  }

  setActiveTab(activeTab: string): void {
    if (this.destroyed || this.localPeer.activeTab === activeTab) {
      return;
    }
    this.localPeer = {
      ...this.localPeer,
      activeTab,
    };
    this.awareness.setLocalStateField("user", {
      name: this.localPeer.displayName,
      color: this.localPeer.color,
      colorLight: `${this.localPeer.color}33`,
      userId: this.localPeer.userId,
      activeTab,
    });
    if (this.channel && this.status === "connected") {
      void this.channel.track(this.localPeer);
    }
  }

  broadcastOwnerSaved(version: number, savedAt = new Date().toISOString()): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    void this.channel.send({
      type: "broadcast",
      event: "collab:saved",
      payload: {
        senderId: this.localPeer.userId,
        version,
        savedAt,
      },
    });
  }

  broadcastCollaboratorRevoked(targetUserId: string): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    void this.channel.send({
      type: "broadcast",
      event: "collab:revoked",
      payload: {
        senderId: this.localPeer.userId,
        targetUserId,
      },
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    if (this.updateFlushTimer) {
      clearTimeout(this.updateFlushTimer);
      this.updateFlushTimer = null;
    }
    if (this.awarenessFlushTimer) {
      clearTimeout(this.awarenessFlushTimer);
      this.awarenessFlushTimer = null;
    }
    if (this.seedTimer) {
      clearTimeout(this.seedTimer);
      this.seedTimer = null;
    }

    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);

    try {
      removeAwarenessStates(this.awareness, [this.doc.clientID], "local");
    } catch {
      // Ignora estado já limpo
    }

    this.channel = null;
    this.closeChannel();
  }

  private scheduleInitialSeedIfNeeded(): void {
    if (this.seedTimer || !this.initialSeedValues) {
      return;
    }
    const meta = this.doc.getMap("meta");
    if (meta.get("seeded") === true) {
      return;
    }

    this.seedTimer = setTimeout(() => {
      this.seedTimer = null;
      if (this.destroyed || this.receivedRemoteSync) {
        return;
      }
      if (meta.get("seeded") === true) {
        return;
      }
      const totalCurrent = getYDocTotalTextLength(this.doc, this.fileKeys);
      if (totalCurrent > 0) {
        return;
      }

      this.doc.transact(() => {
        for (const key of this.fileKeys) {
          const initialText = this.initialSeedValues?.[key] ?? "";
          if (initialText.length > 0) {
            this.doc.getText(key).insert(0, initialText);
          }
        }
        meta.set("seeded", true);
      }, YJS_SEED_ORIGIN);
    }, INITIAL_SYNC_WAIT_MS);
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (this.destroyed || origin === YJS_REMOTE_ORIGIN) {
      return;
    }

    const totalLength = getYDocTotalTextLength(this.doc, this.fileKeys);
    if (totalLength > MAX_COLLAB_DOC_LENGTH) {
      this.onLimitWarning?.(
        `O documento atingiu o limite máximo de ${MAX_COLLAB_DOC_LENGTH.toLocaleString("pt-BR")} caracteres para colaboração.`,
      );
      return;
    }

    this.pendingUpdates.push(update);
    if (!this.updateFlushTimer) {
      this.updateFlushTimer = setTimeout(() => {
        this.updateFlushTimer = null;
        this.flushPendingUpdates();
      }, OUTBOUND_UPDATE_COALESCE_MS);
    }
  };

  private flushPendingUpdates(): void {
    if (
      this.destroyed ||
      !this.channel ||
      this.status !== "connected" ||
      this.pendingUpdates.length === 0
    ) {
      return;
    }

    if (!this.outboundUpdateLimiter.tryConsume()) {
      if (!this.updateFlushTimer) {
        this.updateFlushTimer = setTimeout(() => {
          this.updateFlushTimer = null;
          this.flushPendingUpdates();
        }, 120);
      }
      return;
    }

    const merged =
      this.pendingUpdates.length === 1
        ? this.pendingUpdates[0]!
        : Y.mergeUpdates(this.pendingUpdates);
    this.pendingUpdates = [];

    if (merged.byteLength > MAX_INCREMENTAL_PAYLOAD_BYTES) {
      this.onLimitWarning?.(
        "Alteração muito grande para envio em tempo real (limite de 64 KB por pacote).",
      );
      return;
    }

    void this.channel.send({
      type: "broadcast",
      event: "yjs:update",
      payload: {
        senderId: this.localPeer.userId,
        data: encodeUint8ToBase64(merged),
      },
    });
  }

  private handleAwarenessUpdate = (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (this.destroyed || origin === YJS_REMOTE_ORIGIN) {
      return;
    }
    for (const clientId of [
      ...changes.added,
      ...changes.updated,
      ...changes.removed,
    ]) {
      this.pendingAwarenessClients.add(clientId);
    }
    if (!this.awarenessFlushTimer) {
      this.awarenessFlushTimer = setTimeout(() => {
        this.awarenessFlushTimer = null;
        this.flushPendingAwareness();
      }, OUTBOUND_AWARENESS_THROTTLE_MS);
    }
  };

  private flushPendingAwareness(): void {
    if (
      this.destroyed ||
      !this.channel ||
      this.status !== "connected" ||
      this.pendingAwarenessClients.size === 0
    ) {
      return;
    }
    if (!this.outboundAwarenessLimiter.tryConsume()) {
      return;
    }

    const clientIds = Array.from(this.pendingAwarenessClients);
    this.pendingAwarenessClients.clear();
    const encoded = encodeAwarenessUpdate(this.awareness, clientIds);
    if (encoded.byteLength > MAX_INCREMENTAL_PAYLOAD_BYTES) {
      return;
    }

    void this.channel.send({
      type: "broadcast",
      event: "yjs:awareness",
      payload: {
        senderId: this.localPeer.userId,
        data: encodeUint8ToBase64(encoded),
      },
    });
  }

  private broadcastLocalAwarenessNow(): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    const encoded = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
    void this.channel.send({
      type: "broadcast",
      event: "yjs:awareness",
      payload: {
        senderId: this.localPeer.userId,
        data: encodeUint8ToBase64(encoded),
      },
    });
  }

  private sendSyncStep1(): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    const stateVector = Y.encodeStateVector(this.doc);
    void this.channel.send({
      type: "broadcast",
      event: "yjs:sync-step1",
      payload: {
        senderId: this.localPeer.userId,
        data: encodeUint8ToBase64(stateVector),
      },
    });
  }

  private allowInboundFromPeer(senderId: string): boolean {
    if (!senderId || senderId === this.localPeer.userId) {
      return false;
    }
    let limiter = this.inboundLimiters.get(senderId);
    if (!limiter) {
      limiter = new SlidingWindowRateLimiter(MAX_INBOUND_EVENTS_PER_SEC_PER_PEER);
      this.inboundLimiters.set(senderId, limiter);
    }
    return limiter.tryConsume();
  }

  private handleInboundSyncStep1(payload: unknown): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    const record = payload as { senderId?: unknown; data?: unknown } | null;
    if (
      typeof record?.senderId !== "string" ||
      typeof record?.data !== "string"
    ) {
      return;
    }
    if (!this.allowInboundFromPeer(record.senderId)) {
      return;
    }

    const remoteStateVector = decodeBase64ToUint8(record.data);
    if (!remoteStateVector) {
      return;
    }

    const meta = this.doc.getMap("meta");
    const hasContent =
      meta.get("seeded") === true ||
      getYDocTotalTextLength(this.doc, this.fileKeys) > 0;
    if (!hasContent) {
      return;
    }

    try {
      const diff = Y.encodeStateAsUpdate(this.doc, remoteStateVector);
      if (diff.byteLength === 0 || diff.byteLength > MAX_SYNC_PAYLOAD_BYTES) {
        return;
      }
      void this.channel.send({
        type: "broadcast",
        event: "yjs:sync-step2",
        payload: {
          senderId: this.localPeer.userId,
          targetId: record.senderId,
          data: encodeUint8ToBase64(diff),
        },
      });
      this.broadcastLocalAwarenessNow();
    } catch {
      // Ignora stateVector malformado
    }
  }

  private handleInboundSyncStep2(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as {
      senderId?: unknown;
      targetId?: unknown;
      data?: unknown;
    } | null;
    if (
      typeof record?.senderId !== "string" ||
      typeof record?.data !== "string"
    ) {
      return;
    }
    if (
      typeof record.targetId === "string" &&
      record.targetId !== this.localPeer.userId
    ) {
      return;
    }
    if (!this.allowInboundFromPeer(record.senderId)) {
      return;
    }

    const bytes = decodeBase64ToUint8(record.data);
    if (!bytes || bytes.byteLength > MAX_SYNC_PAYLOAD_BYTES) {
      return;
    }

    try {
      this.receivedRemoteSync = true;
      Y.applyUpdate(this.doc, bytes, YJS_REMOTE_ORIGIN);
    } catch {
      // Ignora payload corrompido
    }
  }

  private handleInboundUpdate(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as { senderId?: unknown; data?: unknown } | null;
    if (
      typeof record?.senderId !== "string" ||
      typeof record?.data !== "string"
    ) {
      return;
    }
    if (!this.allowInboundFromPeer(record.senderId)) {
      return;
    }

    const bytes = decodeBase64ToUint8(record.data);
    if (!bytes || bytes.byteLength > MAX_INCREMENTAL_PAYLOAD_BYTES) {
      return;
    }

    try {
      this.receivedRemoteSync = true;
      Y.applyUpdate(this.doc, bytes, YJS_REMOTE_ORIGIN);
    } catch {
      // Ignora update corrompido
    }
  }

  private handleInboundAwareness(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as { senderId?: unknown; data?: unknown } | null;
    if (
      typeof record?.senderId !== "string" ||
      typeof record?.data !== "string"
    ) {
      return;
    }
    if (!this.allowInboundFromPeer(record.senderId)) {
      return;
    }

    const bytes = decodeBase64ToUint8(record.data);
    if (!bytes || bytes.byteLength > MAX_INCREMENTAL_PAYLOAD_BYTES) {
      return;
    }

    try {
      applyAwarenessUpdate(this.awareness, bytes, YJS_REMOTE_ORIGIN);
    } catch {
      // Ignora awareness malformado
    }
  }

  private handleInboundOwnerSaved(payload: unknown): void {
    const record = payload as {
      senderId?: unknown;
      version?: unknown;
      savedAt?: unknown;
    } | null;
    if (
      typeof record?.senderId !== "string" ||
      record.senderId === this.localPeer.userId ||
      typeof record?.version !== "number" ||
      typeof record?.savedAt !== "string"
    ) {
      return;
    }
    this.onOwnerSaved?.({
      version: record.version,
      savedAt: record.savedAt,
    });
  }

  private handleInboundRevoked(payload: unknown): void {
    const record = payload as { targetUserId?: unknown } | null;
    if (record?.targetUserId === this.localPeer.userId) {
      this.setStatus("revoked");
      this.onRevoked?.();
      this.destroy();
    }
  }

  private emitPresencePeers(): void {
    if (this.destroyed || !this.channel) {
      return;
    }
    const state = this.channel.presenceState();
    const byUserId = new Map<string, CollabPresencePeer>();

    for (const entries of Object.values(state)) {
      if (!Array.isArray(entries)) {
        continue;
      }
      for (const raw of entries) {
        const entry = raw as Partial<CollabPresencePeer> | null;
        if (!entry || typeof entry.userId !== "string") {
          continue;
        }
        byUserId.set(entry.userId, {
          userId: entry.userId,
          username:
            typeof entry.username === "string" ? entry.username : "colega",
          displayName:
            typeof entry.displayName === "string"
              ? entry.displayName
              : "Estudante",
          color: typeof entry.color === "string" ? entry.color : "#F59E0B",
          activeTab:
            typeof entry.activeTab === "string" ? entry.activeTab : "main",
          isOwner: Boolean(entry.isOwner),
          joinedAt:
            typeof entry.joinedAt === "string"
              ? entry.joinedAt
              : new Date().toISOString(),
        });
      }
    }

    const peers = Array.from(byUserId.values())
      .sort((a, b) => {
        if (a.isOwner !== b.isOwner) {
          return a.isOwner ? -1 : 1;
        }
        return a.joinedAt.localeCompare(b.joinedAt);
      })
      .slice(0, MAX_COLLAB_SESSION_USERS);

    this.onPeersChange?.(peers);
  }
}

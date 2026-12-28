import * as Y from "yjs";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { translateForScreen } from "@/modules/i18n/i18n-service";
import {
  openResilientChannel,
  type ChannelStatus,
} from "@/lib/supabase/resilient-channel";
import {
  ACK_DELAYS_MS,
  buildCollabChannelTopic,
  INITIAL_SYNC_WAIT_MS,
  MAX_COLLAB_DOC_LENGTH,
  MAX_COLLAB_SESSION_USERS,
  MAX_INBOUND_EVENTS_PER_SEC_PER_PEER,
  MAX_INCREMENTAL_PAYLOAD_BYTES,
  MAX_OUTBOUND_AWARENESS_PER_SEC,
  MAX_OUTBOUND_UPDATES_PER_SEC,
  MAX_SYNC_PAYLOAD_BYTES,
  MISSING_UPDATES_MAX_RETRIES,
  MISSING_UPDATES_RETRY_MS,
  OUTBOUND_AWARENESS_THROTTLE_MS,
  OUTBOUND_UPDATE_COALESCE_MS,
  PEER_SYNC_GIVE_UP_MS,
  ROOM_CHECK_DELAY_MS,
  type CollabConnectionStatus,
  type CollabPresencePeer,
} from "@/modules/sandbox/collab/collab-schemas";
import {
  FILE_KEY_PREFIX,
  isDocReady,
  readSeedId,
  seedDoc,
} from "@/modules/sandbox/collab/collab-files";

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

export function getYDocTotalTextLength(doc: Y.Doc): number {
  let total = 0;
  for (const key of Array.from(doc.share.keys())) {
    if (key.startsWith(FILE_KEY_PREFIX)) {
      total += doc.getText(key).length;
    }
  }
  return total;
}

/** Resumo do documento inteiro, incluindo o que foi apagado (o vetor de estado não vê isso). */
function digestDoc(doc: Y.Doc): number {
  let hash = 0x811c9dc5;
  for (const byte of Y.encodeSnapshot(Y.snapshot(doc))) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

/** Quem respondeu à sincronização tem algo que este documento ainda não recebeu? */
function isBehind(doc: Y.Doc, remoteStateVector: Uint8Array): boolean {
  const mine = Y.decodeStateVector(Y.encodeStateVector(doc));
  for (const [clientId, clock] of Y.decodeStateVector(remoteStateVector)) {
    if (clock > (mine.get(clientId) ?? 0)) {
      return true;
    }
  }
  return false;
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

/** De onde veio o documento: criado aqui, recebido da pessoa dona ou de outra colega. */
export type ReadySource = "seed" | "owner" | "peer";

export interface SupabaseYjsProviderOptions {
  client: CoditSupabaseClient;
  projectId: string;
  doc: Y.Doc;
  awareness: Awareness;
  localPeer: Omit<CollabPresencePeer, "joinedAt">;
  ownerId?: string;
  /** Endereço atual da sala; `null` quando a pessoa já não tem acesso. */
  resolveTopic?: () => Promise<string | null>;
  /** Lido só na hora de semear: o que foi digitado enquanto conectava também entra. */
  initialSeedValues?: Record<string, string> | (() => Record<string, string>);
  onReady?: (source: ReadySource) => void;
  /** Outra pessoa, com prioridade, tem um documento de outra origem. */
  onSuperseded?: () => void;
  /** A pessoa dona confirmou ter exatamente o que está aqui. */
  onOwnerInSync?: () => void;
  /** Nada aqui espera confirmação: o que chegar da pessoa dona continua confirmado. */
  isOwnerInSync?: () => boolean;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPresencePeer[]) => void;
  onOwnerSaved?: (info: { version: number; savedAt: string }) => void;
  onRevoked?: () => void;
  onLimitWarning?: (message: string) => void;
}

export class SupabaseYjsProvider {
  private readonly client: CoditSupabaseClient;
  private readonly projectId: string;
  private doc: Y.Doc;
  private awareness: Awareness;
  private localPeer: CollabPresencePeer;
  private readonly ownerId?: string;
  private readonly resolveTopic?: () => Promise<string | null>;
  private readonly initialSeedValues?: SupabaseYjsProviderOptions["initialSeedValues"];
  private readonly onReady?: (source: ReadySource) => void;
  private readonly onSuperseded?: () => void;
  private readonly onOwnerInSync?: () => void;
  private readonly isOwnerInSync?: () => boolean;
  private readonly onStatusChange?: (status: CollabConnectionStatus) => void;
  private readonly onPeersChange?: (peers: CollabPresencePeer[]) => void;
  private readonly onOwnerSaved?: (info: { version: number; savedAt: string }) => void;
  private readonly onRevoked?: () => void;
  private readonly onLimitWarning?: (message: string) => void;

  private channel: RealtimeChannel | null = null;
  private topic: string | null = null;
  private roomTimer: ReturnType<typeof setTimeout> | null = null;
  private isCheckingRoom = false;
  private closeChannel: () => void = () => {};
  private status: CollabConnectionStatus = "idle";
  private destroyed = false;
  private hasSubscribedOnce = false;
  private ready = false;
  private peers: CollabPresencePeer[] = [];
  private seedWaitStartedAt = 0;
  private missingTimer: ReturnType<typeof setTimeout> | null = null;
  private missingRetries = 0;
  private ackTimers: ReturnType<typeof setTimeout>[] = [];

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
    this.localPeer = {
      ...options.localPeer,
      joinedAt: new Date().toISOString(),
      hasDoc: false,
    };
    this.ownerId = options.ownerId;
    this.resolveTopic = options.resolveTopic;
    this.initialSeedValues = options.initialSeedValues;
    this.onReady = options.onReady;
    this.onSuperseded = options.onSuperseded;
    this.onOwnerInSync = options.onOwnerInSync;
    this.isOwnerInSync = options.isOwnerInSync;
    this.onStatusChange = options.onStatusChange;
    this.onPeersChange = options.onPeersChange;
    this.onOwnerSaved = options.onOwnerSaved;
    this.onRevoked = options.onRevoked;
    this.onLimitWarning = options.onLimitWarning;

    this.announceUser();
  }

  private announceUser(): void {
    this.awareness.setLocalStateField("user", {
      name: this.localPeer.displayName,
      color: this.localPeer.color,
      colorLight: `${this.localPeer.color}33`,
      userId: this.localPeer.userId,
      activeTab: this.localPeer.activeTab,
    });
  }

  private attachDoc(): void {
    this.doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);
    this.awareness.on("change", this.handleAwarenessChange);
  }

  private detachDoc(): void {
    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);
    this.awareness.off("change", this.handleAwarenessChange);
    try {
      removeAwarenessStates(this.awareness, [this.doc.clientID], "local");
    } catch {
      // Ignora estado já limpo
    }
  }

  /** Recomeça com um documento vazio no mesmo canal, para receber o da outra pessoa. */
  replaceDoc(doc: Y.Doc, awareness: Awareness): void {
    if (this.destroyed) {
      return;
    }
    this.detachDoc();
    this.pendingUpdates = [];
    this.pendingAwarenessClients.clear();
    this.cancelAcks();
    this.missingRetries = 0;
    this.ready = false;
    this.localPeer = { ...this.localPeer, hasDoc: false };
    this.doc = doc;
    this.awareness = awareness;
    this.announceUser();
    this.attachDoc();
    if (this.channel && this.status === "connected") {
      void this.channel.track(this.localPeer);
      this.sendSyncStep1();
      this.scheduleInitialSeedIfNeeded();
    }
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
    this.attachDoc();
    if (this.resolveTopic) {
      void this.checkRoom();
    } else {
      this.openRoom(buildCollabChannelTopic(this.projectId));
    }
  }

  private openRoom(topic: string): void {
    this.closeRoom();
    this.topic = topic;
    this.closeChannel = openResilientChannel(
      this.client,
      () => (this.channel = this.createChannel(topic)),
      { onStatus: (status) => this.handleChannelStatus(status) },
    );
  }

  private closeRoom(): void {
    this.channel = null;
    this.topic = null;
    this.peers = [];
    const close = this.closeChannel;
    this.closeChannel = () => {};
    close();
  }

  /** Alguém perdeu o acesso: sai já da sala antiga, onde essa pessoa ainda escuta. */
  private leaveForNewRoom(): void {
    if (this.destroyed || !this.resolveTopic) {
      return;
    }
    this.closeRoom();
    this.setStatus("reconnecting");
    void this.checkRoom();
  }

  /** Confere com o servidor em que sala o projeto está e se o acesso continua valendo. */
  private async checkRoom(): Promise<void> {
    if (!this.resolveTopic || this.isCheckingRoom) {
      return;
    }
    this.isCheckingRoom = true;
    let topic: string | null | undefined;
    try {
      topic = await this.resolveTopic();
    } catch {
      topic = undefined;
    }
    this.isCheckingRoom = false;
    if (this.destroyed) {
      return;
    }
    if (topic === null) {
      this.endAccess();
    } else if (topic === undefined) {
      this.scheduleRoomCheck();
    } else if (topic !== this.topic) {
      this.openRoom(topic);
    }
  }

  private scheduleRoomCheck(): void {
    if (this.roomTimer || !this.resolveTopic) {
      return;
    }
    this.roomTimer = setTimeout(() => {
      this.roomTimer = null;
      if (this.status !== "connected") {
        void this.checkRoom();
      }
    }, ROOM_CHECK_DELAY_MS);
  }

  private endAccess(): void {
    this.setStatus("revoked");
    this.onRevoked?.();
    this.destroy();
  }

  private createChannel(topic: string): RealtimeChannel {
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
      .on("broadcast", { event: "yjs:ack" }, ({ payload }) => {
        this.handleInboundAck(payload);
      })
      .on("broadcast", { event: "yjs:awareness" }, ({ payload }) => {
        this.handleInboundAwareness(payload);
      })
      .on("broadcast", { event: "collab:saved" }, ({ payload }) => {
        this.handleInboundOwnerSaved(payload);
      })
      .on("broadcast", { event: "collab:room-changed" }, () => {
        this.leaveForNewRoom();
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
    // A recusa pode ser a sala antiga, ou o acesso que terminou enquanto estava sem rede.
    this.scheduleRoomCheck();
  }

  setActiveTab(activeTab: string): void {
    if (this.destroyed || this.localPeer.activeTab === activeTab) {
      return;
    }
    this.localPeer = {
      ...this.localPeer,
      activeTab,
    };
    // Sem `track()`: o Realtime encerra o canal de quem atualiza a presença mais de
    // 5 vezes em 30 s, e trocar de arquivo derrubava a sessão.
    this.announceUser();
    this.emitPresencePeers();
  }

  /** O arquivo aberto de cada pessoa, pela mesma via do cursor. */
  private readActiveTabs(): Map<string, string> {
    const tabs = new Map<string, string>();
    for (const state of this.awareness.getStates().values()) {
      const user = state.user as { userId?: unknown; activeTab?: unknown } | undefined;
      if (typeof user?.userId === "string" && typeof user.activeTab === "string") {
        tabs.set(user.userId, user.activeTab);
      }
    }
    return tabs;
  }

  private handleAwarenessChange = (): void => {
    const tabs = this.readActiveTabs();
    if (this.peers.some((peer) => (tabs.get(peer.userId) ?? peer.activeTab) !== peer.activeTab)) {
      this.emitPresencePeers();
    }
  };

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
    this.leaveForNewRoom();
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
    if (this.missingTimer) {
      clearTimeout(this.missingTimer);
      this.missingTimer = null;
    }

    this.cancelAcks();
    this.detachDoc();
    if (this.roomTimer) {
      clearTimeout(this.roomTimer);
      this.roomTimer = null;
    }
    this.closeRoom();
  }

  /** A pessoa dona vence; sem ela, o menor id. Todos chegam à mesma resposta. */
  private outranks(otherId: string): boolean {
    if (this.localPeer.isOwner) {
      return true;
    }
    return otherId !== this.ownerId && this.localPeer.userId < otherId;
  }

  isOwnerReachable(): boolean {
    return (
      this.status === "connected" &&
      this.peers.some((peer) => peer.isOwner && peer.userId !== this.localPeer.userId)
    );
  }

  /** Quantas pessoas presentes, fora a dona, têm prioridade sobre esta. */
  countPeersAhead(): number {
    return this.peers.filter(
      (peer) => peer.userId < this.localPeer.userId && peer.userId !== this.ownerId,
    ).length;
  }

  hasPendingUpdates(): boolean {
    return this.pendingUpdates.length > 0;
  }

  private markReadyIfSeeded(source: ReadySource): void {
    if (this.ready || !isDocReady(this.doc)) {
      return;
    }
    this.ready = true;
    this.localPeer = { ...this.localPeer, hasDoc: true };
    if (this.channel && this.status === "connected") {
      void this.channel.track(this.localPeer);
    }
    this.onReady?.(source);
  }

  private scheduleInitialSeedIfNeeded(): void {
    if (this.seedTimer || this.ready || !this.initialSeedValues) {
      return;
    }
    this.seedWaitStartedAt = Date.now();
    this.waitForDocOrSeed();
  }

  /**
   * Sozinho na sala, cria o documento. Com alguém que já o tem, pede de novo em vez
   * de criar outro: dois documentos somados mostrariam todo o código em dobro.
   */
  private waitForDocOrSeed(): void {
    this.seedTimer = setTimeout(() => {
      this.seedTimer = null;
      if (this.destroyed || this.ready || !this.initialSeedValues) {
        return;
      }
      const others = this.peers.filter((peer) => peer.userId !== this.localPeer.userId);
      const mustWait = others.some(
        (peer) => peer.hasDoc !== false || !this.outranks(peer.userId),
      );
      if (mustWait && Date.now() - this.seedWaitStartedAt < PEER_SYNC_GIVE_UP_MS) {
        this.sendSyncStep1();
        this.waitForDocOrSeed();
        return;
      }
      const values =
        typeof this.initialSeedValues === "function"
          ? this.initialSeedValues()
          : this.initialSeedValues;
      seedDoc(this.doc, values, YJS_SEED_ORIGIN);
      this.markReadyIfSeeded("seed");
    }, INITIAL_SYNC_WAIT_MS);
  }

  /** Chegou uma edição que depende de outra perdida no caminho: pede o que falta. */
  private requestMissingUpdates(): void {
    if (!this.doc.store.pendingStructs) {
      this.missingRetries = 0;
      return;
    }
    if (this.missingTimer || this.missingRetries >= MISSING_UPDATES_MAX_RETRIES) {
      return;
    }
    this.missingTimer = setTimeout(() => {
      this.missingTimer = null;
      if (this.destroyed || !this.doc.store.pendingStructs) {
        return;
      }
      this.missingRetries += 1;
      this.sendSyncStep1();
      this.requestMissingUpdates();
    }, MISSING_UPDATES_RETRY_MS);
  }

  /** Documentos de origens diferentes não se somam: quem tem menos prioridade recomeça. */
  private acceptsLineage(senderId: string, seed: unknown): boolean {
    const mine = readSeedId(this.doc);
    if (typeof seed !== "number" || mine === null || seed === mine) {
      return true;
    }
    if (this.outranks(senderId)) {
      // Avisa a outra ponta de que existe este documento.
      this.sendSyncStep1();
    } else {
      this.onSuperseded?.();
    }
    return false;
  }

  private cancelAcks(): void {
    this.ackTimers.forEach(clearTimeout);
    this.ackTimers = [];
  }

  /**
   * Quando a edição para, cada ponta anuncia o que tem. É assim que se descobre
   * uma mensagem perdida sem outra depois dela, e que a pessoa dona recebeu tudo.
   */
  private scheduleAcks(): void {
    this.cancelAcks();
    this.ackTimers = ACK_DELAYS_MS.map((delay) => setTimeout(() => this.sendAck(), delay));
  }

  private sendAck(): void {
    if (this.destroyed || !this.channel || this.status !== "connected" || !isDocReady(this.doc)) {
      return;
    }
    void this.channel.send({
      type: "broadcast",
      event: "yjs:ack",
      payload: {
        senderId: this.localPeer.userId,
        seed: readSeedId(this.doc),
        digest: digestDoc(this.doc),
        data: encodeUint8ToBase64(Y.encodeStateVector(this.doc)),
      },
    });
  }

  private handleInboundAck(payload: unknown): void {
    if (this.destroyed || !isDocReady(this.doc)) {
      return;
    }
    const record = payload as {
      senderId?: unknown;
      seed?: unknown;
      digest?: unknown;
      data?: unknown;
    } | null;
    if (typeof record?.senderId !== "string" || typeof record.data !== "string") {
      return;
    }
    if (
      !this.allowInboundFromPeer(record.senderId) ||
      !this.acceptsLineage(record.senderId, record.seed)
    ) {
      return;
    }
    if (record.digest === digestDoc(this.doc)) {
      if (record.senderId === this.ownerId) {
        this.onOwnerInSync?.();
      } else if (this.localPeer.isOwner) {
        this.sendAck();
      }
      return;
    }
    const remoteStateVector = decodeBase64ToUint8(record.data);
    if (!remoteStateVector) {
      return;
    }
    try {
      this.sendDocTo(record.senderId, remoteStateVector);
      this.sendSyncStep1();
    } catch {
      // Ignora stateVector malformado
    }
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (this.destroyed) {
      return;
    }
    this.scheduleAcks();
    if (origin === YJS_REMOTE_ORIGIN) {
      return;
    }

    const totalLength = getYDocTotalTextLength(this.doc);
    if (totalLength > MAX_COLLAB_DOC_LENGTH) {
      this.onLimitWarning?.(
        translateForScreen("collab.documentTooLarge", { max: MAX_COLLAB_DOC_LENGTH }),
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

    if (merged.byteLength > MAX_SYNC_PAYLOAD_BYTES) {
      this.onLimitWarning?.(translateForScreen("collab.changeTooLarge"));
      return;
    }

    void this.channel.send({
      type: "broadcast",
      // Uma colagem grande cabe no pacote de sincronização; descartá-la deixaria
      // as próximas edições presas na outra ponta.
      event: merged.byteLength > MAX_INCREMENTAL_PAYLOAD_BYTES ? "yjs:sync-step2" : "yjs:update",
      payload: {
        senderId: this.localPeer.userId,
        seed: readSeedId(this.doc),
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

  sendSyncStep1(): void {
    if (this.destroyed || !this.channel || this.status !== "connected") {
      return;
    }
    const stateVector = Y.encodeStateVector(this.doc);
    void this.channel.send({
      type: "broadcast",
      event: "yjs:sync-step1",
      payload: {
        senderId: this.localPeer.userId,
        seed: readSeedId(this.doc),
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
    const record = payload as { senderId?: unknown; seed?: unknown; data?: unknown } | null;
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
    if (!remoteStateVector || !this.acceptsLineage(record.senderId, record.seed)) {
      return;
    }

    try {
      // Responde antes de pedir: ao contrário, as duas pontas pediriam em círculo.
      this.sendDocTo(record.senderId, remoteStateVector);
      if (isBehind(this.doc, remoteStateVector)) {
        this.sendSyncStep1();
      }
    } catch {
      // Ignora stateVector malformado
    }
  }

  private sendDocTo(targetId: string, remoteStateVector: Uint8Array): void {
    if (!isDocReady(this.doc) && getYDocTotalTextLength(this.doc) === 0) {
      return;
    }
    const diff = Y.encodeStateAsUpdate(this.doc, remoteStateVector);
    if (diff.byteLength === 0 || diff.byteLength > MAX_SYNC_PAYLOAD_BYTES) {
      return;
    }
    void this.channel?.send({
      type: "broadcast",
      event: "yjs:sync-step2",
      payload: {
        senderId: this.localPeer.userId,
        targetId,
        seed: readSeedId(this.doc),
        data: encodeUint8ToBase64(diff),
      },
    });
    this.broadcastLocalAwarenessNow();
  }

  private handleInboundSyncStep2(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as {
      senderId?: unknown;
      targetId?: unknown;
      seed?: unknown;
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

    this.applyRemote(record.senderId, record.seed, bytes);
  }

  private handleInboundUpdate(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as { senderId?: unknown; seed?: unknown; data?: unknown } | null;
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

    this.applyRemote(record.senderId, record.seed, bytes);
  }

  private applyRemote(senderId: string, seed: unknown, bytes: Uint8Array): void {
    if (!this.acceptsLineage(senderId, seed)) {
      return;
    }
    const stillInSync = senderId === this.ownerId && this.isOwnerInSync?.() === true;
    try {
      Y.applyUpdate(this.doc, bytes, YJS_REMOTE_ORIGIN);
    } catch {
      // Ignora pacote corrompido
      return;
    }
    this.markReadyIfSeeded(senderId === this.ownerId ? "owner" : "peer");
    this.requestMissingUpdates();
    if (stillInSync) {
      this.onOwnerInSync?.();
    }
  }

  private handleInboundAwareness(payload: unknown): void {
    if (this.destroyed) {
      return;
    }
    const record = payload as { senderId?: unknown; seed?: unknown; data?: unknown } | null;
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
      this.endAccess();
    }
  }

  private emitPresencePeers(): void {
    if (this.destroyed || !this.channel) {
      return;
    }
    const state = this.channel.presenceState();
    const activeTabs = this.readActiveTabs();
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
            activeTabs.get(entry.userId) ??
            (typeof entry.activeTab === "string" ? entry.activeTab : "main"),
          isOwner: Boolean(entry.isOwner),
          joinedAt:
            typeof entry.joinedAt === "string"
              ? entry.joinedAt
              : new Date().toISOString(),
          hasDoc: typeof entry.hasDoc === "boolean" ? entry.hasDoc : undefined,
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

    this.peers = peers;
    this.onPeersChange?.(peers);
  }
}

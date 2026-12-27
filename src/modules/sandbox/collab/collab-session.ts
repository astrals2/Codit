import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import type { SandboxProjectFiles } from "@/modules/sandbox/sandbox-files";
import {
  FILE_KEY_PREFIX,
  getFileText,
  isDocReady,
  keepSharedLines,
  mergeThreeWay,
  readDocEntry,
  readDocFiles,
  readDocPaths,
  writeDocEntry,
  writeDocFiles,
  writeText,
} from "@/modules/sandbox/collab/collab-files";
import { RESTART_TURN_MS } from "@/modules/sandbox/collab/collab-schemas";
import {
  SupabaseYjsProvider,
  type ReadySource,
  type SupabaseYjsProviderOptions,
} from "@/modules/sandbox/collab/supabase-yjs-provider";

export interface SandboxCollabEditorBinding {
  yText: Y.Text;
  awareness: Awareness;
  undoManager: Y.UndoManager;
}

export type CollabBindings = Record<string, SandboxCollabEditorBinding>;

interface CollabSessionOptions
  extends Pick<
    SupabaseYjsProviderOptions,
    | "client"
    | "projectId"
    | "localPeer"
    | "ownerId"
    | "resolveTopic"
    | "onStatusChange"
    | "onPeersChange"
    | "onOwnerSaved"
    | "onRevoked"
    | "onLimitWarning"
  > {
  /** Arquivos que estão na tela agora, inclusive o que foi digitado enquanto conectava. */
  readLocalFiles: () => SandboxProjectFiles;
  readLocalEntry: () => string;
  onFiles: (files: SandboxProjectFiles, entry: string | null) => void;
  onBindings: (bindings: CollabBindings | null) => void;
}

/**
 * Uma sessão de edição em dupla. O documento é um só do começo ao fim: arquivos
 * entram e saem dele, e uma queda de rede não o descarta.
 *
 * `base` guarda os arquivos na última vez em que a pessoa dona confirmou ter tudo.
 * O que passa disso só existe aqui, e é o que se reaplica se for preciso recomeçar.
 */
export class CollabSession {
  private doc = new Y.Doc();
  private awareness = new Awareness(this.doc);
  private bindings: CollabBindings = {};
  private live = false;
  private restarted = false;
  private turnTimer: ReturnType<typeof setTimeout> | undefined;
  private base: SandboxProjectFiles;
  private readonly provider: SupabaseYjsProvider;

  constructor(private readonly options: CollabSessionOptions) {
    this.base = options.readLocalFiles();
    this.doc.on("afterTransaction", this.handleTransaction);
    this.provider = new SupabaseYjsProvider({
      client: options.client,
      projectId: options.projectId,
      doc: this.doc,
      awareness: this.awareness,
      localPeer: options.localPeer,
      ownerId: options.ownerId,
      resolveTopic: options.resolveTopic,
      onStatusChange: options.onStatusChange,
      onPeersChange: options.onPeersChange,
      onOwnerSaved: options.onOwnerSaved,
      onRevoked: options.onRevoked,
      onLimitWarning: options.onLimitWarning,
      initialSeedValues: () =>
        Object.fromEntries(
          Object.entries(options.readLocalFiles()).map(([path, text]) => [
            `${FILE_KEY_PREFIX}${path}`,
            text,
          ]),
        ),
      onReady: (source) => this.handleReady(source),
      onSuperseded: () => this.restart(),
      onOwnerInSync: () => {
        if (this.live) this.base = this.readFiles();
      },
      isOwnerInSync: () => this.live && !this.differsFromBase(),
    });
  }

  connect(): void {
    this.provider.connect();
  }

  destroy(): void {
    this.provider.destroy();
    this.closeDoc();
  }

  setActiveTab(activeTab: string): void {
    this.provider.setActiveTab(activeTab);
  }

  broadcastOwnerSaved(version: number): void {
    this.provider.broadcastOwnerSaved(version);
  }

  broadcastCollaboratorRevoked(targetUserId: string): void {
    this.provider.broadcastCollaboratorRevoked(targetUserId);
  }

  replaceText(path: string, next: string): void {
    if (this.live) writeText(getFileText(this.doc, path), next);
  }

  /** Mudança feita fora do editor: criar, renomear, importar, restaurar versão. */
  writeFiles(files: SandboxProjectFiles): void {
    if (this.live) writeDocFiles(this.doc, files, { canChangeList: this.isOwner });
  }

  writeEntry(entry: string): void {
    if (this.live && this.isOwner) writeDocEntry(this.doc, entry);
  }

  /** Quem é colaborador não salva no banco: isto só existe nesta aba. */
  hasUnsharedEdits(): boolean {
    if (this.isOwner) return false;
    if (this.live && this.provider.isOwnerReachable() && !this.provider.hasPendingUpdates()) {
      return false;
    }
    return this.differsFromBase();
  }

  private differsFromBase(): boolean {
    const current = this.options.readLocalFiles();
    return Object.entries(current).some(([path, text]) => (this.base[path] ?? "") !== text);
  }

  private get isOwner(): boolean {
    return this.options.localPeer.isOwner;
  }

  private handleReady(source: ReadySource): void {
    const wait = this.restarted && source !== "seed" ? this.provider.countPeersAhead() : 0;
    this.restarted = false;
    if (wait === 0) {
      this.goLive(source);
      return;
    }
    this.turnTimer = setTimeout(() => {
      // Pega o que a vez anterior devolveu, mesmo que o aviso tenha se perdido.
      this.provider.sendSyncStep1();
      this.turnTimer = setTimeout(() => this.goLive(source), RESTART_TURN_MS / 3);
    }, (wait - 1 / 3) * RESTART_TURN_MS);
  }

  private goLive(source: ReadySource): void {
    if (source !== "seed") this.mergeLocalEdits(source);
    this.live = true;
    if (this.isOwner) {
      // Documento de versão antiga ainda não tem a lista de arquivos.
      writeDocFiles(this.doc, this.readFiles(), { canChangeList: true });
      writeDocEntry(this.doc, this.options.readLocalEntry());
    }
    this.publish();
  }

  private mergeLocalEdits(source: ReadySource): void {
    const mine = this.options.readLocalFiles();
    const theirs = readDocFiles(this.doc, Object.keys(mine));
    const merged = { ...theirs };
    for (const [path, text] of Object.entries(mine)) {
      if (Object.hasOwn(theirs, path)) {
        merged[path] = mergeThreeWay(this.base[path] ?? "", text, theirs[path]!);
      } else if (this.isOwner) {
        merged[path] = text;
      }
    }
    // Só a pessoa dona garante o que tem. De outra colega, conta apenas o que já era
    // confirmado: assim o que falta no documento dela não parece apagado por mim.
    this.base =
      source === "owner"
        ? theirs
        : Object.fromEntries(
            Object.entries(theirs).map(([path, text]) => [
              path,
              keepSharedLines(this.base[path] ?? "", text),
            ]),
          );
    writeDocFiles(this.doc, merged, { canChangeList: this.isOwner });
  }

  private restart(): void {
    this.closeDoc();
    this.restarted = true;
    this.doc = new Y.Doc();
    this.awareness = new Awareness(this.doc);
    this.doc.on("afterTransaction", this.handleTransaction);
    this.provider.replaceDoc(this.doc, this.awareness);
  }

  private closeDoc(): void {
    this.live = false;
    clearTimeout(this.turnTimer);
    this.doc.off("afterTransaction", this.handleTransaction);
    for (const binding of Object.values(this.bindings)) binding.undoManager.destroy();
    this.bindings = {};
    this.options.onBindings(null);
    this.awareness.destroy();
    this.doc.destroy();
  }

  private readFiles(): SandboxProjectFiles {
    return readDocFiles(this.doc, Object.keys(this.options.readLocalFiles()));
  }

  private handleTransaction = (transaction: Y.Transaction): void => {
    if (this.live && isDocReady(this.doc) && transaction.changed.size > 0) this.publish();
  };

  private publish(): void {
    this.refreshBindings();
    this.options.onFiles(this.readFiles(), readDocEntry(this.doc));
  }

  private refreshBindings(): void {
    const keys = readDocPaths(this.doc, Object.keys(this.options.readLocalFiles())).map(
      (path) => `${FILE_KEY_PREFIX}${path}`,
    );
    const current = Object.keys(this.bindings);
    if (keys.length === current.length && keys.every((key) => this.bindings[key])) return;

    const next: CollabBindings = {};
    for (const key of keys) {
      const yText = this.doc.getText(key);
      next[key] = this.bindings[key] ?? {
        yText,
        awareness: this.awareness,
        undoManager: new Y.UndoManager(yText),
      };
    }
    for (const key of current) {
      if (!next[key]) this.bindings[key]!.undoManager.destroy();
    }
    this.bindings = next;
    this.options.onBindings(next);
  }
}

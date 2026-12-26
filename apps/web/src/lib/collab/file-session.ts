import * as Y from "yjs";
import { IndexeddbPersistence } from "y-indexeddb";
import type { Socket } from "socket.io-client";
import { Emitter, Store, uid } from "./store";

export const TEXT_KEY = "content";
export const REMOTE = Symbol("remote");

export type SaveState = "loading" | "saved" | "saving" | "offline" | "error";

export interface FileSessionState {
  save: SaveState;
  readOnly: boolean;
  generation: number;
  pending: number;
  lastSavedAt: number | null;
  error: string | null;
}

type Events = {
  rebound: { previousText: string | null; generation: number; restoredFrom?: string; by?: string };
  doc: Y.Doc;
};

const FLUSH_MS = 40;
const ACK_TIMEOUT_MS = 8000;

/**
 * One open file. Local edits apply instantly; each batch becomes a binary Yjs
 * update with a unique change id that stays in the outbox until the server
 * acknowledges a durable write. On reconnect the client exchanges state vectors
 * and sends only what the server is missing.
 */
export class FileSession {
  doc!: Y.Doc;
  text!: Y.Text;
  undo!: Y.UndoManager;
  readonly store: Store<FileSessionState>;
  readonly events = new Emitter<Events>();
  private outbox = new Map<string, Uint8Array>();
  private inflight = new Set<string>();
  private buffer: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private persistence: IndexeddbPersistence | null = null;
  private synced = false;
  private destroyed = false;
  private syncing: Promise<void> | null = null;
  /** Origin used by the editor binding so undo only tracks this person's edits. */
  localOrigin: unknown = null;

  constructor(private socket: () => Socket | null, readonly roomId: string, readonly fileId: string, generation: number) {
    this.store = new Store<FileSessionState>({ save: "loading", readOnly: false, generation, pending: 0, lastSavedAt: null, error: null });
    this.createDoc(generation);
  }

  get generation() {
    return this.store.get().generation;
  }

  private createDoc(generation: number) {
    this.doc = new Y.Doc();
    this.text = this.doc.getText(TEXT_KEY);
    this.undo = new Y.UndoManager(this.text, { trackedOrigins: new Set([this.localOrigin ?? "local"]), captureTimeout: 400 });
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE || origin === this.persistence) return;
      this.buffer.push(update);
      this.scheduleFlush();
      this.refreshSave();
    });
    // Local cache of the document so unacknowledged edits survive a reload while offline.
    if (typeof indexedDB !== "undefined") {
      this.persistence = new IndexeddbPersistence(`codesync:${this.fileId}:${generation}`, this.doc);
    }
    this.events.emit("doc", this.doc);
  }

  /** Called by the binding once it knows its origin object. */
  setLocalOrigin(origin: unknown) {
    this.localOrigin = origin;
    this.undo.addTrackedOrigin(origin);
  }

  async sync(): Promise<void> {
    if (this.syncing) return this.syncing;
    this.syncing = this.doSync().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async doSync(): Promise<void> {
    const socket = this.socket();
    if (!socket?.connected || this.destroyed) return;
    if (this.persistence) await this.persistence.whenSynced.catch(() => {});
    const res = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck("file:sync", {
      roomId: this.roomId, fileId: this.fileId, generation: this.generation, stateVector: Y.encodeStateVector(this.doc),
    }).catch(() => null);
    if (!res) {
      this.store.set({ save: "offline" });
      return;
    }
    if (!res.ok) {
      this.store.set({ save: "error", error: res.error ?? "Could not open file" });
      return;
    }
    if (res.stale || res.generation !== this.generation) {
      this.rebind(res.generation);
      return this.doSync();
    }
    Y.applyUpdate(this.doc, new Uint8Array(res.update), REMOTE);
    this.store.set({ readOnly: Boolean(res.readOnly), error: null });
    this.synced = true;

    // Whatever the server lacks (offline edits, unacknowledged batches) becomes one new change.
    this.buffer = [];
    this.outbox.clear();
    this.inflight.clear();
    if (!res.readOnly) {
      const missing = Y.encodeStateAsUpdate(this.doc, new Uint8Array(res.stateVector));
      if (hasContent(missing)) this.outbox.set(uid(), missing);
    }
    this.refreshSave();
    void this.flushOutbox();
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (!this.buffer.length) return;
      const merged = this.buffer.length === 1 ? this.buffer[0]! : Y.mergeUpdates(this.buffer);
      this.buffer = [];
      this.outbox.set(uid(), merged);
      void this.flushOutbox();
    }, FLUSH_MS);
  }

  private async flushOutbox() {
    const socket = this.socket();
    if (!socket?.connected || !this.synced || this.destroyed || this.store.get().readOnly) return this.refreshSave();
    for (const [changeId, update] of this.outbox) {
      if (this.inflight.has(changeId)) continue;
      this.inflight.add(changeId);
      this.refreshSave();
      const generation = this.generation;
      socket.timeout(ACK_TIMEOUT_MS).emitWithAck("file:update", { roomId: this.roomId, fileId: this.fileId, generation, changeId, update })
        .then((res: { ok: boolean; code?: string; error?: string }) => {
          this.inflight.delete(changeId);
          if (generation !== this.generation) return;
          if (res.ok) {
            this.outbox.delete(changeId);
            this.store.set({ lastSavedAt: Date.now(), error: null });
          } else if (res.code === "stale_generation") {
            void this.sync();
          } else if (res.code === "forbidden" || res.code === "not_joined") {
            this.outbox.delete(changeId);
            this.store.set({ readOnly: res.code === "forbidden", error: res.error ?? null });
          } else {
            this.store.set({ error: res.error ?? "Could not save" });
          }
          this.refreshSave();
        })
        .catch(() => {
          // No acknowledgment: keep the change and retry after reconnecting.
          this.inflight.delete(changeId);
          this.refreshSave();
        });
    }
  }

  private refreshSave() {
    const pending = this.outbox.size + this.buffer.length;
    const connected = this.socket()?.connected ?? false;
    const s = this.store.get();
    let save: SaveState = s.save;
    if (!this.synced) save = connected ? "loading" : "offline";
    else if (!connected) save = "offline";
    else if (pending > 0) save = "saving";
    else save = s.error ? "error" : "saved";
    if (save !== s.save || pending !== s.pending) this.store.set({ save, pending });
  }

  onDisconnect() {
    this.synced = false;
    this.inflight.clear();
    this.refreshSave();
  }

  applyRemote(generation: number, update: Uint8Array) {
    if (generation !== this.generation) return;
    Y.applyUpdate(this.doc, update, REMOTE);
  }

  /** A restore created a new generation: drop the old document and load the new one. */
  rebind(generation: number, meta: { restoredFrom?: string; by?: string } = {}) {
    if (generation === this.generation) return;
    const hadPending = this.outbox.size + this.buffer.length > 0;
    const previousText = hadPending ? this.text.toString() : null;
    const oldPersistence = this.persistence;
    this.doc.destroy();
    void oldPersistence?.clearData().catch(() => {});
    this.outbox.clear();
    this.inflight.clear();
    this.buffer = [];
    this.synced = false;
    this.store.set({ generation, save: "loading" });
    this.createDoc(generation);
    if (this.localOrigin) this.undo.addTrackedOrigin(this.localOrigin);
    this.events.emit("rebound", { previousText, generation, ...meta });
    void this.sync();
  }

  hasUnsaved() {
    return this.outbox.size + this.buffer.length > 0;
  }

  destroy() {
    this.destroyed = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.socket()?.emit("file:close", { fileId: this.fileId });
    void this.persistence?.destroy();
    this.doc.destroy();
  }
}

/** An update with no structs and an empty delete set encodes to two zero bytes. */
function hasContent(update: Uint8Array) {
  return !(update.length <= 2 && update.every((b) => b === 0));
}

/** Removes cached documents from this browser (called on sign-out). */
export async function clearLocalCaches() {
  if (typeof indexedDB === "undefined" || !("databases" in indexedDB)) return;
  const dbs = await indexedDB.databases();
  await Promise.all(dbs.filter((d) => d.name?.startsWith("codesync:")).map((d) => new Promise((r) => {
    const req = indexedDB.deleteDatabase(d.name!);
    req.onsuccess = req.onerror = req.onblocked = () => r(null);
  })));
}

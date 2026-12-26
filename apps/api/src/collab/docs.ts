import * as Y from "yjs";
import type { Db } from "../lib/db.js";
import { HttpError } from "../lib/http.js";

export const TEXT_KEY = "content";
const COMPACT_EVERY = 200; // updates per file before writing a recovery checkpoint
const IDLE_EVICT_MS = 5 * 60 * 1000;

interface LiveDoc {
  fileId: string;
  generation: number;
  doc: Y.Doc;
  lastSeq: number;
  sinceCheckpoint: number;
  lastUsed: number;
}

/**
 * Owns the server copy of every open file's Y.Doc.
 *
 * Durability: an update is acknowledged only after it is appended to the
 * FileUpdate journal. A file is rebuilt from its newest recovery checkpoint
 * plus every later journal entry, so restarting the API loses nothing that
 * was acknowledged.
 */
export class DocManager {
  private docs = new Map<string, LiveDoc>();
  private loading = new Map<string, Promise<LiveDoc>>();
  private locks = new Map<string, Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private db: Db) {}

  start() {
    this.timer = setInterval(() => void this.evictIdle(), 60_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Serializes work per file so journal order matches apply order. */
  private withLock<T>(fileId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(fileId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(fileId, next);
    next.finally(() => {
      if (this.locks.get(fileId) === next) this.locks.delete(fileId);
    }).catch(() => {});
    return next;
  }

  async get(fileId: string): Promise<LiveDoc> {
    const live = this.docs.get(fileId);
    if (live) {
      live.lastUsed = Date.now();
      return live;
    }
    let pending = this.loading.get(fileId);
    if (!pending) {
      pending = this.load(fileId).finally(() => this.loading.delete(fileId));
      this.loading.set(fileId, pending);
    }
    return pending;
  }

  private async load(fileId: string): Promise<LiveDoc> {
    const file = await this.db.file.findUnique({ where: { id: fileId } });
    if (!file || file.kind !== "file") throw new HttpError(404, "File not found", "not_found");
    const doc = await this.rebuild(fileId, file.generation);
    const lastSeq = doc.lastSeq;
    const live: LiveDoc = { fileId, generation: file.generation, doc: doc.doc, lastSeq, sinceCheckpoint: doc.applied, lastUsed: Date.now() };
    this.docs.set(fileId, live);
    return live;
  }

  /** Builds a document from the newest checkpoint plus later journal entries. */
  async rebuild(fileId: string, generation: number, uptoSeq?: number) {
    const doc = new Y.Doc({ gc: true });
    const checkpoint = await this.db.checkpoint.findFirst({
      where: { fileId, generation, ...(uptoSeq !== undefined ? { coveredSeq: { lte: uptoSeq } } : {}) },
      orderBy: { coveredSeq: "desc" },
    });
    if (checkpoint) Y.applyUpdate(doc, new Uint8Array(checkpoint.state));
    const updates = await this.db.fileUpdate.findMany({
      where: {
        fileId,
        generation,
        seq: { gt: checkpoint?.coveredSeq ?? 0, ...(uptoSeq !== undefined ? { lte: uptoSeq } : {}) },
      },
      orderBy: { seq: "asc" },
    });
    for (const u of updates) Y.applyUpdate(doc, new Uint8Array(u.payload));
    const lastSeq = updates.at(-1)?.seq ?? checkpoint?.coveredSeq ?? 0;
    return { doc, lastSeq, applied: updates.length };
  }

  /** Creates the first checkpoint for a new file with optional initial content. */
  async initFile(fileId: string, content = "") {
    const doc = new Y.Doc();
    if (content) doc.getText(TEXT_KEY).insert(0, content);
    await this.db.checkpoint.create({
      data: { fileId, generation: 1, coveredSeq: 0, state: Buffer.from(Y.encodeStateAsUpdate(doc)) },
    });
  }

  async text(fileId: string): Promise<string> {
    const live = await this.get(fileId);
    return live.doc.getText(TEXT_KEY).toString();
  }

  async sync(fileId: string, generation: number, stateVector: Uint8Array) {
    const live = await this.get(fileId);
    if (generation !== live.generation) {
      // The client is on an old generation (a restore happened): send nothing,
      // tell it to rebind to the current generation.
      return { generation: live.generation, update: new Uint8Array(), stateVector: Y.encodeStateVector(live.doc), stale: true };
    }
    let update: Uint8Array;
    try {
      update = Y.encodeStateAsUpdate(live.doc, stateVector);
    } catch {
      update = Y.encodeStateAsUpdate(live.doc);
    }
    return { generation: live.generation, update, stateVector: Y.encodeStateVector(live.doc), stale: false };
  }

  /**
   * Validates, persists and applies one client update.
   * Returns the journal sequence number; duplicates (same changeId) return the original.
   */
  async applyUpdate(params: { fileId: string; generation: number; changeId: string; update: Uint8Array; authorId: string }) {
    return this.withLock(params.fileId, async () => {
      const live = await this.get(params.fileId);
      if (params.generation !== live.generation) {
        throw new HttpError(409, "This file was restored to another version. Reloading the latest copy.", "stale_generation");
      }
      const existing = await this.db.fileUpdate.findUnique({
        where: { fileId_changeId: { fileId: params.fileId, changeId: params.changeId } },
        select: { seq: true },
      });
      if (existing) return { seq: existing.seq, duplicate: true };

      // Reject malformed payloads before they reach the journal.
      try {
        Y.decodeUpdate(params.update);
      } catch {
        throw new HttpError(400, "Malformed update", "bad_update");
      }

      const row = await this.db.fileUpdate.create({
        data: {
          fileId: params.fileId,
          generation: live.generation,
          changeId: params.changeId,
          payload: Buffer.from(params.update),
          authorId: params.authorId,
        },
        select: { seq: true },
      });
      Y.applyUpdate(live.doc, params.update, "remote");
      live.lastSeq = row.seq;
      live.sinceCheckpoint++;
      live.lastUsed = Date.now();
      this.db.file.update({ where: { id: params.fileId }, data: { updatedAt: new Date() } }).catch(() => {});
      if (live.sinceCheckpoint >= COMPACT_EVERY) void this.compact(params.fileId).catch((e) => console.error("[docs] compact failed", e?.message));
      return { seq: row.seq, duplicate: false };
    });
  }

  /**
   * Writes a recovery checkpoint through the current sequence, verifies that a
   * rebuild from it matches the live text, then prunes only covered entries.
   */
  async compact(fileId: string) {
    return this.withLock(fileId, async () => {
      const live = await this.get(fileId);
      const state = Y.encodeStateAsUpdate(live.doc);
      const coveredSeq = live.lastSeq;
      await this.db.checkpoint.create({
        data: { fileId, generation: live.generation, coveredSeq, state: Buffer.from(state) },
      });
      const check = await this.rebuild(fileId, live.generation, coveredSeq);
      const expected = live.doc.getText(TEXT_KEY).toString();
      if (check.doc.getText(TEXT_KEY).toString() !== expected) {
        console.error("[docs] checkpoint verification failed; journal kept", fileId);
        return { pruned: 0, verified: false };
      }
      // With playback recording on, the journal is kept (until the retention job prunes it)
      // along with the generation's earliest checkpoint, which is where a replay starts.
      const file = await this.db.file.findUnique({ where: { id: fileId }, select: { room: { select: { recordPlayback: true } } } });
      const recording = file?.room.recordPlayback ?? false;
      const { count } = recording ? { count: 0 } : await this.db.fileUpdate.deleteMany({ where: { fileId, seq: { lte: coveredSeq } } });
      const all = await this.db.checkpoint.findMany({
        where: { fileId },
        orderBy: [{ generation: "desc" }, { coveredSeq: "desc" }],
        select: { id: true, generation: true },
      });
      const keep = new Set(all.slice(0, 2).map((c) => c.id));
      if (recording) {
        const earliest = all.filter((c) => c.generation === live.generation).at(-1);
        if (earliest) keep.add(earliest.id);
      }
      const old = all.filter((c) => !keep.has(c.id));
      if (old.length) await this.db.checkpoint.deleteMany({ where: { id: { in: old.map((c) => c.id) } } });
      live.sinceCheckpoint = 0;
      return { pruned: count, verified: true };
    });
  }

  /**
   * Starts a new generation containing `text`. Callers save a pre-restore copy first.
   * Old-generation journal entries are dropped once the new checkpoint exists.
   */
  async restore(fileId: string, text: string) {
    return this.withLock(fileId, async () => {
      const live = await this.get(fileId);
      const generation = live.generation + 1;
      const doc = new Y.Doc();
      doc.getText(TEXT_KEY).insert(0, text);
      const lastSeq = live.lastSeq;
      await this.db.$transaction([
        this.db.checkpoint.create({ data: { fileId, generation, coveredSeq: lastSeq, state: Buffer.from(Y.encodeStateAsUpdate(doc)) } }),
        this.db.file.update({ where: { id: fileId }, data: { generation } }),
        this.db.fileUpdate.deleteMany({ where: { fileId, generation: { lt: generation } } }),
        this.db.checkpoint.deleteMany({ where: { fileId, generation: { lt: generation } } }),
      ]);
      live.doc.destroy();
      this.docs.set(fileId, { fileId, generation, doc, lastSeq, sinceCheckpoint: 0, lastUsed: Date.now() });
      return { generation };
    });
  }

  /**
   * Prunes playback history older than the retention window: keeps the newest
   * checkpoint created before the cutoff as the new starting point.
   */
  async pruneHistory(retentionMs: number) {
    const cutoff = new Date(Date.now() - retentionMs);
    const files = await this.db.fileUpdate.groupBy({ by: ["fileId"], where: { createdAt: { lt: cutoff } } });
    let pruned = 0;
    for (const { fileId } of files) {
      await this.withLock(fileId, async () => {
        const file = await this.db.file.findUnique({ where: { id: fileId }, select: { generation: true } });
        if (!file) return;
        const anchor = await this.db.checkpoint.findFirst({
          where: { fileId, generation: file.generation, createdAt: { lt: cutoff } },
          orderBy: { coveredSeq: "desc" },
        });
        if (!anchor) return;
        const { count } = await this.db.fileUpdate.deleteMany({ where: { fileId, seq: { lte: anchor.coveredSeq } } });
        await this.db.checkpoint.deleteMany({ where: { fileId, generation: file.generation, coveredSeq: { lt: anchor.coveredSeq } } });
        pruned += count;
      });
    }
    return { files: files.length, pruned };
  }

  /** Everything needed to replay the current generation: checkpoints plus journal entries. */
  async history(fileId: string, limit = 20_000) {
    const file = await this.db.file.findUnique({ where: { id: fileId }, select: { generation: true } });
    if (!file) throw new HttpError(404, "File not found", "not_found");
    const checkpoints = await this.db.checkpoint.findMany({
      where: { fileId, generation: file.generation }, orderBy: { coveredSeq: "asc" },
      select: { coveredSeq: true, state: true, createdAt: true },
    });
    const base = checkpoints[0];
    const updates = await this.db.fileUpdate.findMany({
      where: { fileId, generation: file.generation, seq: { gt: base?.coveredSeq ?? 0 } },
      orderBy: { seq: "asc" },
      take: limit + 1,
      select: { seq: true, payload: true, authorId: true, createdAt: true },
    });
    return { generation: file.generation, checkpoints, updates: updates.slice(0, limit), truncated: updates.length > limit };
  }

  forget(fileId: string) {
    this.docs.get(fileId)?.doc.destroy();
    this.docs.delete(fileId);
  }

  private async evictIdle() {
    const now = Date.now();
    for (const [fileId, live] of this.docs) {
      if (now - live.lastUsed < IDLE_EVICT_MS) continue;
      try {
        if (live.sinceCheckpoint > 0) await this.compact(fileId);
      } catch {
        /* keep journal; still safe to evict */
      }
      this.forget(fileId);
    }
  }

  /** Test helper: drop all in-memory state as if the process restarted. */
  resetMemory() {
    for (const id of [...this.docs.keys()]) this.forget(id);
  }
}

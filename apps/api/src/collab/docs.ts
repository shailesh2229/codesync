import * as Y from "yjs";
import type { Prisma } from "@prisma/client";
import type { Db } from "../lib/db.js";
import { HttpError } from "../lib/http.js";

export const TEXT_KEY = "content";
const COMPACT_EVERY = 200; // updates per file before writing a recovery checkpoint
const IDLE_EVICT_MS = 5 * 60 * 1000;

type Tx = Prisma.TransactionClient;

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
 * was acknowledged. The journal is also how several API processes agree: each
 * one reads what the others added before it writes or tidies anything.
 */
export class DocManager {
  private docs = new Map<string, LiveDoc>();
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

  /** Serializes work per file in this process, before anything waits on the database. */
  private withLock<T>(fileId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(fileId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(fileId, next);
    next.finally(() => {
      if (this.locks.get(fileId) === next) this.locks.delete(fileId);
    }).catch(() => {});
    return next;
  }

  /**
   * Runs `fn` as the only writer of this file anywhere, on an up-to-date copy.
   *
   * Several API processes may share the database. The lock makes journal order
   * equal commit order, so "everything after lastSeq" really is everything this
   * copy hasn't seen, and nobody can tidy the journal while we read it.
   * `after` runs once the transaction is committed. If anything fails, the
   * in-memory copy is dropped and rebuilt from the journal next time.
   */
  private exclusive<T>(fileId: string, fn: (tx: Tx, live: LiveDoc) => Promise<T>, after?: (live: LiveDoc, result: T) => void): Promise<T> {
    return this.withLock(fileId, async () => {
      try {
        const [live, result] = await this.db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${fileId}, 0))`;
          const fresh = await this.catchUp(tx, fileId);
          return [fresh, await fn(tx, fresh)] as const;
        }, { maxWait: 10_000, timeout: 20_000 });
        after?.(live, result);
        return result;
      } catch (e) {
        if (!(e instanceof HttpError) || e.status === 404) this.forget(fileId);
        throw e;
      }
    });
  }

  /** Brings this process's copy up to the journal. Call with the file locked. */
  private async catchUp(tx: Tx, fileId: string): Promise<LiveDoc> {
    const file = await tx.file.findUnique({ where: { id: fileId }, select: { kind: true, generation: true } });
    if (!file || file.kind !== "file") throw new HttpError(404, "File not found", "not_found");
    let live = this.docs.get(fileId);
    if (live && live.generation !== file.generation) {
      this.forget(fileId); // restored through another copy
      live = undefined;
    }
    const seen = await this.rebuild(fileId, file.generation, { tx, onto: live });
    if (live) {
      live.lastSeq = seen.lastSeq;
      live.sinceCheckpoint += seen.applied;
    } else {
      live = { fileId, generation: file.generation, doc: seen.doc, lastSeq: seen.lastSeq, sinceCheckpoint: seen.applied, lastUsed: 0 };
      this.docs.set(fileId, live);
    }
    live.lastUsed = Date.now();
    return live;
  }

  /** The current document. Read it straight away; it changes as people type. */
  get(fileId: string): Promise<LiveDoc> {
    return this.exclusive(fileId, async (_tx, live) => live);
  }

  /**
   * Builds a document from the newest checkpoint plus later journal entries.
   * With `onto`, adds only what that copy is missing. Its journal entries may have
   * been tidied into a checkpoint since, which Yjs merges without repeating anything.
   */
  async rebuild(fileId: string, generation: number, opts: { uptoSeq?: number; tx?: Tx; onto?: { doc: Y.Doc; lastSeq: number } } = {}) {
    const db = opts.tx ?? this.db, doc = opts.onto?.doc ?? new Y.Doc({ gc: true });
    const upto = opts.uptoSeq !== undefined ? { lte: opts.uptoSeq } : {};
    const checkpoint = await db.checkpoint.findFirst({
      where: { fileId, generation, coveredSeq: { gt: opts.onto?.lastSeq ?? -1, ...upto } },
      orderBy: { coveredSeq: "desc" },
    });
    if (checkpoint) Y.applyUpdate(doc, new Uint8Array(checkpoint.state), "remote");
    const from = checkpoint?.coveredSeq ?? opts.onto?.lastSeq ?? 0;
    const updates = await db.fileUpdate.findMany({ where: { fileId, generation, seq: { gt: from, ...upto } }, orderBy: { seq: "asc" } });
    for (const u of updates) Y.applyUpdate(doc, new Uint8Array(u.payload), "remote");
    return { doc, lastSeq: updates.at(-1)?.seq ?? from, applied: updates.length };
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
    const { fileId, changeId, update, authorId } = params;
    return this.exclusive(fileId, async (tx, live) => {
      if (params.generation !== live.generation) {
        throw new HttpError(409, "This file was restored to another version. Reloading the latest copy.", "stale_generation");
      }
      const existing = await tx.fileUpdate.findUnique({ where: { fileId_changeId: { fileId, changeId } }, select: { seq: true } });
      if (existing) return { seq: existing.seq, duplicate: true };

      // Reject malformed payloads before they reach the journal.
      try {
        Y.decodeUpdate(update);
      } catch {
        throw new HttpError(400, "Malformed update", "bad_update");
      }

      const row = await tx.fileUpdate.create({ data: { fileId, generation: live.generation, changeId, payload: Buffer.from(update), authorId }, select: { seq: true } });
      return { seq: row.seq, duplicate: false };
    }, (live, result) => {
      if (result.duplicate) return;
      Y.applyUpdate(live.doc, update, "remote");
      live.lastSeq = result.seq;
      live.sinceCheckpoint++;
      this.db.file.update({ where: { id: fileId }, data: { updatedAt: new Date() } }).catch(() => {});
      if (live.sinceCheckpoint >= COMPACT_EVERY) void this.compact(fileId).catch((e) => console.error("[docs] compact failed", e?.message));
    });
  }

  /**
   * Writes a recovery checkpoint through the current sequence, verifies that a
   * rebuild from it matches the live text, then prunes only covered entries.
   */
  async compact(fileId: string) {
    return this.exclusive(fileId, async (tx, live) => {
      const state = Y.encodeStateAsUpdate(live.doc);
      const coveredSeq = live.lastSeq;
      const saved = await tx.checkpoint.create({ data: { fileId, generation: live.generation, coveredSeq, state: Buffer.from(state) } });
      const check = await this.rebuild(fileId, live.generation, { uptoSeq: coveredSeq, tx });
      if (check.doc.getText(TEXT_KEY).toString() !== live.doc.getText(TEXT_KEY).toString()) {
        console.error("[docs] checkpoint verification failed; journal kept", fileId);
        await tx.checkpoint.delete({ where: { id: saved.id } });
        return { pruned: 0, verified: false };
      }
      // With playback recording on, the journal is kept (until the retention job prunes it)
      // along with the generation's earliest checkpoint, which is where a replay starts.
      const file = await tx.file.findUnique({ where: { id: fileId }, select: { room: { select: { recordPlayback: true } } } });
      const recording = file?.room.recordPlayback ?? false;
      const { count } = recording ? { count: 0 } : await tx.fileUpdate.deleteMany({ where: { fileId, seq: { lte: coveredSeq } } });
      const all = await tx.checkpoint.findMany({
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
      if (old.length) await tx.checkpoint.deleteMany({ where: { id: { in: old.map((c) => c.id) } } });
      return { pruned: count, verified: true };
    }, (live, result) => { if (result.verified) live.sinceCheckpoint = 0; });
  }

  /**
   * Starts a new generation containing `text`. Callers save a pre-restore copy first.
   * Old-generation journal entries are dropped once the new checkpoint exists.
   */
  async restore(fileId: string, text: string) {
    return this.exclusive(fileId, async (tx, live) => {
      const generation = live.generation + 1;
      const doc = new Y.Doc();
      doc.getText(TEXT_KEY).insert(0, text);
      await tx.checkpoint.create({ data: { fileId, generation, coveredSeq: live.lastSeq, state: Buffer.from(Y.encodeStateAsUpdate(doc)) } });
      await tx.file.update({ where: { id: fileId }, data: { generation } });
      await tx.fileUpdate.deleteMany({ where: { fileId, generation: { lt: generation } } });
      await tx.checkpoint.deleteMany({ where: { fileId, generation: { lt: generation } } });
      return { generation };
    }, () => this.forget(fileId)); // the next use loads the new generation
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
      await this.exclusive(fileId, async (tx, { generation }) => {
        const anchor = await tx.checkpoint.findFirst({
          where: { fileId, generation, createdAt: { lt: cutoff } },
          orderBy: { coveredSeq: "desc" },
        });
        if (!anchor) return;
        const { count } = await tx.fileUpdate.deleteMany({ where: { fileId, seq: { lte: anchor.coveredSeq } } });
        await tx.checkpoint.deleteMany({ where: { fileId, generation, coveredSeq: { lt: anchor.coveredSeq } } });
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

import { Router } from "express";
import { fileCreateSchema, fileUpdateSchema, restoreSchema, versionCreateSchema } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { asyncHandler, notFound, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import { requireAccess, requireFileAccess } from "../rooms/access.js";
import { createNode, deleteNode, fileSummary, listFiles, updateNode } from "./service.js";
import type { DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";

export function filesRouter(db: Db, docs: DocManager, rt: () => Realtime | null) {
  const r = Router();

  const broadcastTree = async (roomId: string, change: Record<string, unknown>) => {
    rt()?.emitRoom(roomId, "files:changed", { roomId, files: await listFiles(db, roomId), ...change });
  };

  r.get("/rooms/:id/files", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "file:read");
    res.json({ files: await listFiles(db, access.roomId) });
  }));

  r.post("/rooms/:id/files", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "file:write");
    const input = parse(fileCreateSchema, req.body);
    const file = await createNode(db, docs, access.roomId, input);
    await broadcastTree(access.roomId, { created: file.id, by: me.id });
    res.status(201).json({ file: fileSummary(file) });
  }));

  /** Edit history for the playback timeline (current generation only). */
  r.get("/files/:id/playback", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "file:read");
    if (file.kind !== "file") throw notFound("Not a file");
    const room = await db.room.findUniqueOrThrow({ where: { id: file.roomId }, select: { recordPlayback: true } });
    const h = await docs.history(file.id);
    const authorIds = [...new Set(h.updates.map((u) => u.authorId))];
    const users = await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, displayName: true } });
    res.json({
      fileId: file.id, name: file.name, generation: h.generation, recording: room.recordPlayback, truncated: h.truncated,
      authors: Object.fromEntries(users.map((u) => [u.id, u.displayName])),
      checkpoints: h.checkpoints.map((c) => ({ coveredSeq: c.coveredSeq, at: c.createdAt, state: Buffer.from(c.state).toString("base64") })),
      updates: h.updates.map((u) => ({ seq: u.seq, at: u.createdAt, authorId: u.authorId, update: Buffer.from(u.payload).toString("base64") })),
    });
  }));

  r.get("/files/:id/content", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "file:read");
    if (file.kind !== "file") throw notFound("Not a file");
    res.json({ text: await docs.text(file.id), generation: file.generation });
  }));

  r.patch("/files/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "file:write");
    const input = parse(fileUpdateSchema, req.body);
    const updated = await updateNode(db, file.id, input);
    await broadcastTree(file.roomId, { updated: file.id, by: me.id });
    res.json({ file: fileSummary(updated) });
  }));

  r.delete("/files/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "file:write");
    const ids = await deleteNode(db, file.id);
    for (const id of ids) docs.forget(id);
    rt()?.forgetFiles(ids);
    await broadcastTree(file.roomId, { deleted: ids, by: me.id });
    res.json({ deleted: ids });
  }));

  // ---- Version history ---------------------------------------------------
  r.get("/files/:id/versions", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "file:read");
    const snaps = await db.snapshot.findMany({ where: { fileId: file.id }, orderBy: { createdAt: "desc" }, take: 100 });
    const authors = await db.user.findMany({ where: { id: { in: [...new Set(snaps.map((s) => s.creatorId))] } }, select: { id: true, displayName: true } });
    const nameOf = new Map(authors.map((a) => [a.id, a.displayName]));
    res.json({
      versions: snaps.map((s) => ({
        id: s.id, label: s.label, kind: s.kind, createdAt: s.createdAt, creatorId: s.creatorId,
        creatorName: nameOf.get(s.creatorId) ?? "Former member", generation: s.generation, size: s.text.length,
        lines: s.text.split("\n").length,
      })),
    });
  }));

  r.get("/versions/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const snap = await db.snapshot.findUnique({ where: { id: req.params.id as string } });
    if (!snap) throw notFound("Version not found");
    await requireFileAccess(db, snap.fileId, me.id, "file:read");
    res.json({ version: { id: snap.id, label: snap.label, text: snap.text, createdAt: snap.createdAt, kind: snap.kind } });
  }));

  r.post("/files/:id/versions", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "history:create");
    const { label } = parse(versionCreateSchema, req.body);
    const text = await docs.text(file.id);
    const snap = await db.snapshot.create({ data: { fileId: file.id, generation: file.generation, label, text, creatorId: me.id, kind: "named" } });
    rt()?.emitRoom(file.roomId, "history:changed", { fileId: file.id });
    res.status(201).json({ version: { id: snap.id, label: snap.label, createdAt: snap.createdAt } });
  }));

  r.post("/files/:id/restore", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { file } = await requireFileAccess(db, req.params.id as string, me.id, "history:restore");
    const { checkpointId } = parse(restoreSchema, req.body);
    const snap = await db.snapshot.findUnique({ where: { id: checkpointId } });
    if (!snap || snap.fileId !== file.id) throw notFound("Version not found");
    // Save a recovery copy of the current text first.
    const current = await docs.text(file.id);
    const backup = await db.snapshot.create({
      data: { fileId: file.id, generation: file.generation, label: `Before restoring “${snap.label}”`, text: current, creatorId: me.id, kind: "pre-restore" },
    });
    const { generation } = await docs.restore(file.id, snap.text);
    // Ask every open editor to rebind to the new generation.
    rt()?.emitRoom(file.roomId, "file:rebind", { fileId: file.id, generation, restoredFrom: snap.label, by: me.displayName });
    rt()?.emitRoom(file.roomId, "history:changed", { fileId: file.id });
    res.json({ generation, backupId: backup.id });
  }));

  return r;
}

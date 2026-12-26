import { validateFileName, wouldCreateCycle, MAX_FILE_DEPTH } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { badRequest, conflict, notFound } from "../lib/http.js";
import type { DocManager } from "../collab/docs.js";

export const siblingKey = (parentId: string | null, name: string) => `${parentId ?? "root"}/${name.toLowerCase()}`;

export function fileSummary(f: { id: string; parentId: string | null; name: string; kind: string; generation: number; updatedAt: Date }) {
  return { id: f.id, parentId: f.parentId, name: f.name, kind: f.kind as "file" | "folder", generation: f.generation, updatedAt: f.updatedAt.toISOString() };
}

export async function listFiles(db: Db, roomId: string) {
  const files = await db.file.findMany({ where: { roomId, deletedAt: null }, orderBy: [{ kind: "desc" }, { name: "asc" }] });
  return files.map(fileSummary);
}

async function assertParent(db: Db, roomId: string, parentId: string | null) {
  if (!parentId) return;
  const parent = await db.file.findUnique({ where: { id: parentId } });
  // Folder references must stay within the room.
  if (!parent || parent.deletedAt || parent.roomId !== roomId || parent.kind !== "folder") throw badRequest("Parent folder not found in this room");
  let depth = 0;
  let cursor: string | null = parent.parentId;
  while (cursor && depth < MAX_FILE_DEPTH + 1) {
    const p: { parentId: string | null } | null = await db.file.findUnique({ where: { id: cursor }, select: { parentId: true } });
    cursor = p?.parentId ?? null;
    depth++;
  }
  if (depth >= MAX_FILE_DEPTH) throw badRequest("Folders are nested too deeply");
}

async function assertNameFree(db: Db, roomId: string, parentId: string | null, name: string, exceptId?: string) {
  const clash = await db.file.findFirst({ where: { roomId, siblingKey: siblingKey(parentId, name), NOT: exceptId ? { id: exceptId } : undefined } });
  if (clash) throw conflict(`“${name}” already exists in this folder`);
}

export async function createNode(db: Db, docs: DocManager, roomId: string, input: { name: string; kind: "file" | "folder"; parentId: string | null; content?: string }) {
  const err = validateFileName(input.name);
  if (err) throw badRequest(err);
  await assertParent(db, roomId, input.parentId);
  await assertNameFree(db, roomId, input.parentId, input.name);
  const file = await db.file.create({
    data: { roomId, parentId: input.parentId, name: input.name, kind: input.kind, siblingKey: siblingKey(input.parentId, input.name) },
  });
  if (input.kind === "file") await docs.initFile(file.id, input.content ?? "");
  return file;
}

/** Creates (or reuses) folders for a path like "src/lib/a.js" and returns the leaf parent id. */
export async function ensureFolders(db: Db, docs: DocManager, roomId: string, segments: string[]): Promise<string | null> {
  let parentId: string | null = null;
  for (const seg of segments) {
    const existing: { id: string; kind: string } | null = await db.file.findFirst({ where: { roomId, siblingKey: siblingKey(parentId, seg) }, select: { id: true, kind: true } });
    if (existing) {
      if (existing.kind !== "folder") throw conflict(`“${seg}” is a file, not a folder`);
      parentId = existing.id;
    } else {
      const created = await createNode(db, docs, roomId, { name: seg, kind: "folder", parentId });
      parentId = created.id;
    }
  }
  return parentId;
}

export async function updateNode(db: Db, fileId: string, input: { name?: string; parentId?: string | null }) {
  const file = await db.file.findUnique({ where: { id: fileId } });
  if (!file || file.deletedAt) throw notFound("File not found");
  const name = input.name ?? file.name;
  const parentId = input.parentId === undefined ? file.parentId : input.parentId;
  if (input.parentId !== undefined) {
    await assertParent(db, file.roomId, parentId);
    if (file.kind === "folder") {
      const nodes = await db.file.findMany({ where: { roomId: file.roomId, deletedAt: null }, select: { id: true, parentId: true, name: true, kind: true } });
      if (wouldCreateCycle(nodes as never, file.id, parentId)) throw badRequest("A folder cannot be moved inside itself");
    }
  }
  await assertNameFree(db, file.roomId, parentId, name, file.id);
  // The id is stable, so collaborators keep their connection through renames and moves.
  return db.file.update({ where: { id: fileId }, data: { name, parentId, siblingKey: siblingKey(parentId, name) } });
}

/** Soft-deletes a node and everything below it. Returns the deleted ids. */
export async function deleteNode(db: Db, fileId: string): Promise<string[]> {
  const file = await db.file.findUnique({ where: { id: fileId } });
  if (!file || file.deletedAt) throw notFound("File not found");
  const all = await db.file.findMany({ where: { roomId: file.roomId, deletedAt: null }, select: { id: true, parentId: true } });
  const ids = [file.id];
  for (let i = 0; i < ids.length; i++) for (const n of all) if (n.parentId === ids[i]) ids.push(n.id);
  await db.file.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date(), siblingKey: null } });
  return ids;
}

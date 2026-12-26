import { can, isRole, type Action, type Role } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { forbidden, notFound } from "../lib/http.js";

export interface RoomAccess { roomId: string; role: Role; member: boolean; visibility: string; ownerId: string }

/**
 * Resolves the caller's role. Private rooms are invisible to non-members (404),
 * public rooms grant an implicit viewer role.
 */
export async function getAccess(db: Db, roomId: string, userId: string): Promise<RoomAccess | null> {
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: { id: true, visibility: true, ownerId: true, memberships: { where: { userId }, select: { role: true } } },
  });
  if (!room) return null;
  const m = room.memberships[0];
  if (m && isRole(m.role)) return { roomId, role: m.role, member: true, visibility: room.visibility, ownerId: room.ownerId };
  if (room.visibility === "public") return { roomId, role: "viewer", member: false, visibility: room.visibility, ownerId: room.ownerId };
  return null;
}

export async function requireAccess(db: Db, roomId: string, userId: string, action: Action): Promise<RoomAccess> {
  const access = await getAccess(db, roomId, userId);
  if (!access) throw notFound("Room not found or you do not have access");
  if (!can(access.role, action)) throw forbidden(forbiddenMessage(action));
  return access;
}

function forbiddenMessage(action: Action): string {
  switch (action) {
    case "file:write": return "Viewers can read files but cannot change them";
    case "members:manage":
    case "invite:create":
    case "room:manage": return "Only the room owner can do that";
    case "history:restore": return "Only the room owner can restore a version";
    case "interview:host": return "Only the interview host can do that";
    default: return "You do not have permission to do that";
  }
}

/** Finds the room that owns a file, then checks access against that room. */
export async function requireFileAccess(db: Db, fileId: string, userId: string, action: Action) {
  const file = await db.file.findUnique({ where: { id: fileId } });
  if (!file || file.deletedAt) throw notFound("File not found");
  const access = await requireAccess(db, file.roomId, userId, action);
  return { file, access };
}

import { Router } from "express";
import JSZip from "jszip";
import {
  buildPaths, colorFor, inviteCreateSchema, inviteRedeemSchema, memberRoleSchema, roomCreateSchema, roomUpdateSchema,
} from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { asyncHandler, badRequest, forbidden, HttpError, notFound, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import { getAccess, requireAccess } from "./access.js";
import { digest, newToken } from "../lib/tokens.js";
import { TEMPLATES } from "./templates.js";
import { createNode, ensureFolders } from "../files/service.js";
import type { DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";
import { env } from "../env.js";
import { roomSettingsSchema } from "@codesync/shared";
import type { AuthUser } from "../auth/sessions.js";

const ROLE_RANK = { viewer: 0, editor: 1, owner: 2 } as const;

/** Creates template files in a room. */
export async function seedRoom(db: Db, docs: DocManager, roomId: string, nodes: { path: string; content?: string }[]) {
  for (const node of nodes) {
    const parts = node.path.split("/");
    const parentId = await ensureFolders(db, docs, roomId, parts.slice(0, -1));
    await createNode(db, docs, roomId, { name: parts.at(-1)!, kind: "file", parentId, content: node.content });
  }
}

/** With REQUIRE_VERIFIED_EMAIL=true, unverified accounts cannot create rooms or invites. */
function assertVerified(me: AuthUser) {
  if (env.requireVerifiedEmail && !me.isGuest && !me.emailVerified) {
    throw new HttpError(403, "Confirm your email address first. We sent you a link.", "email_unverified");
  }
}

export function roomsRouter(db: Db, docs: DocManager, rt: () => Realtime | null) {
  const r = Router();

  r.get("/rooms", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const memberships = await db.membership.findMany({
      where: { userId: me.id },
      orderBy: { lastOpenedAt: "desc" },
      take: 100,
      include: {
        room: {
          include: {
            owner: { select: { displayName: true } },
            _count: { select: { memberships: true, files: { where: { deletedAt: null, kind: "file" } } } },
            memberships: { take: 5, orderBy: { joinedAt: "asc" }, include: { user: { select: { id: true, displayName: true } } } },
            interviews: { where: { status: { in: ["draft", "running", "paused"] } }, take: 1, select: { status: true } },
          },
        },
      },
    });
    res.json({
      rooms: memberships.map((m) => ({
        id: m.room.id,
        name: m.room.name,
        visibility: m.room.visibility,
        role: m.role,
        ownerName: m.room.owner.displayName,
        memberCount: m.room._count.memberships,
        fileCount: m.room._count.files,
        lastOpenedAt: m.lastOpenedAt.toISOString(),
        updatedAt: m.room.updatedAt.toISOString(),
        interview: m.room.interviews[0]?.status ?? null,
        demo: m.room.demo,
        expiresAt: m.room.expiresAt?.toISOString() ?? null,
        people: m.room.memberships.map((x) => ({ id: x.user.id, displayName: x.user.displayName, color: colorFor(x.user.id) })),
      })),
    });
  }));

  r.post("/rooms", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const input = parse(roomCreateSchema, req.body);
    assertVerified(me);
    const room = await db.room.create({
      data: {
        name: input.name, visibility: input.visibility, ownerId: me.id, memberships: { create: { userId: me.id, role: "owner" } },
        // A guest's rooms expire with the guest unless they create an account.
        expiresAt: me.isGuest ? me.expiresAt : null,
      },
    });
    await seedRoom(db, docs, room.id, TEMPLATES[input.template] ?? []);
    res.status(201).json({ room: { id: room.id, name: room.name, visibility: room.visibility } });
  }));

  r.get("/rooms/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "room:read");
    const room = await db.room.findUniqueOrThrow({ where: { id: access.roomId }, include: { owner: { select: { displayName: true } } } });
    const members = await db.membership.findMany({ where: { roomId: room.id }, include: { user: { select: { displayName: true, email: true } } }, orderBy: { joinedAt: "asc" } });
    res.json({
      room: {
        id: room.id, name: room.name, visibility: room.visibility, ownerId: room.ownerId, ownerName: room.owner.displayName, createdAt: room.createdAt,
        demo: room.demo, expiresAt: room.expiresAt, recordPlayback: room.recordPlayback,
      },
      role: access.role,
      members: members.map((m) => ({
        userId: m.userId,
        displayName: m.user.displayName,
        // Only the owner sees member emails.
        email: access.role === "owner" ? m.user.email : undefined,
        role: m.role,
        joinedAt: m.joinedAt,
        color: colorFor(m.userId),
      })),
      features: { ai: env.aiEnabled, runner: true, runnerProvider: env.pistonUrl ? "piston" : "browser-sandbox", runnable: ["javascript", "python"] },
    });
  }));

  r.patch("/rooms/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "room:manage");
    const input = parse(roomUpdateSchema, req.body);
    const room = await db.room.update({ where: { id: access.roomId }, data: input });
    if (input.visibility) await rt()?.roomVisibilityChanged(room.id, input.visibility);
    rt()?.emitRoom(room.id, "room:updated", { roomId: room.id, name: room.name, visibility: room.visibility });
    res.json({ room: { id: room.id, name: room.name, visibility: room.visibility } });
  }));

  /** Owner settings: session playback recording (disclosed to everyone in the room). */
  r.patch("/rooms/:id/settings", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "room:manage");
    const input = parse(roomSettingsSchema, req.body);
    const room = await db.room.update({ where: { id: access.roomId }, data: { recordPlayback: input.recordPlayback } });
    rt()?.emitRoom(room.id, "room:updated", { roomId: room.id, recordPlayback: room.recordPlayback });
    res.json({ room: { id: room.id, recordPlayback: room.recordPlayback } });
  }));

  r.delete("/rooms/:id", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "room:manage");
    rt()?.emitRoom(access.roomId, "room:deleted", { roomId: access.roomId });
    await db.room.delete({ where: { id: access.roomId } });
    res.json({ ok: true });
  }));

  // ---- Invites ---------------------------------------------------------
  r.get("/rooms/:id/invites", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "invite:create");
    const invites = await db.invite.findMany({ where: { roomId: access.roomId }, orderBy: { createdAt: "desc" }, take: 50 });
    res.json({
      invites: invites.map((i) => ({
        id: i.id, role: i.role, expiresAt: i.expiresAt, maxRedemptions: i.maxRedemptions, redemptions: i.redemptions,
        revokedAt: i.revokedAt, createdAt: i.createdAt,
        active: !i.revokedAt && i.expiresAt.getTime() > Date.now() && i.redemptions < i.maxRedemptions,
      })),
    });
  }));

  r.post("/rooms/:id/invites", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "invite:create");
    assertVerified(me);
    const input = parse(inviteCreateSchema, req.body ?? {});
    const token = newToken(24);
    const invite = await db.invite.create({
      data: {
        roomId: access.roomId, role: input.role, tokenDigest: digest(token), createdById: me.id,
        expiresAt: new Date(Date.now() + input.expiresInHours * 3600 * 1000), maxRedemptions: input.maxRedemptions,
      },
    });
    // The raw token is returned once; only its digest is stored.
    res.status(201).json({ invite: { id: invite.id, role: invite.role, expiresAt: invite.expiresAt, maxRedemptions: invite.maxRedemptions }, token });
  }));

  r.delete("/rooms/:id/invites/:inviteId", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "invite:create");
    const { count } = await db.invite.updateMany({ where: { id: req.params.inviteId as string, roomId: access.roomId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!count) throw notFound("Invite not found");
    res.json({ ok: true });
  }));

  const findUsableInvite = async (token: string) => {
    const invite = await db.invite.findUnique({ where: { tokenDigest: digest(token) }, include: { room: { select: { id: true, name: true, recordPlayback: true, owner: { select: { displayName: true } } } } } });
    if (!invite) throw new HttpError(404, "This invite link is not valid", "invite_invalid");
    if (invite.revokedAt) throw new HttpError(410, "This invite link was revoked by the room owner", "invite_revoked");
    if (invite.expiresAt.getTime() < Date.now()) throw new HttpError(410, "This invite link has expired. Ask for a new one.", "invite_expired");
    if (invite.redemptions >= invite.maxRedemptions) throw new HttpError(410, "This invite link has been used the maximum number of times", "invite_used");
    return invite;
  };

  // Preview works before signing in so the join page can show the room name;
  // the token itself is the credential.
  r.post("/invites/preview", asyncHandler(async (req, res) => {
    const { token } = parse(inviteRedeemSchema, req.body);
    const invite = await findUsableInvite(token);
    res.json({
      room: { id: invite.room.id, name: invite.room.name, ownerName: invite.room.owner.displayName, recordPlayback: invite.room.recordPlayback },
      role: invite.role, expiresAt: invite.expiresAt,
      // Shown before joining so people know edits are kept for replay, and for how long.
      playbackRetentionDays: invite.room.recordPlayback ? env.playbackRetentionDays : null,
    });
  }));

  r.post("/invites/redeem", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { token } = parse(inviteRedeemSchema, req.body);
    const invite = await findUsableInvite(token);
    const existing = await db.membership.findUnique({ where: { roomId_userId: { roomId: invite.roomId, userId: me.id } } });
    if (existing && ROLE_RANK[existing.role as keyof typeof ROLE_RANK] >= ROLE_RANK[invite.role as keyof typeof ROLE_RANK]) {
      res.json({ roomId: invite.roomId, role: existing.role, alreadyMember: true });
      return;
    }
    // Count the redemption atomically so concurrent redeems cannot exceed the limit.
    const { count } = await db.invite.updateMany({
      where: { id: invite.id, revokedAt: null, redemptions: { lt: invite.maxRedemptions } },
      data: { redemptions: { increment: 1 } },
    });
    if (!count) throw new HttpError(410, "This invite link has been used the maximum number of times", "invite_used");
    await db.membership.upsert({
      where: { roomId_userId: { roomId: invite.roomId, userId: me.id } },
      create: { roomId: invite.roomId, userId: me.id, role: invite.role },
      update: { role: invite.role },
    });
    if (existing) await rt()?.roleChanged(invite.roomId, me.id, invite.role as "editor" | "viewer");
    rt()?.emitRoom(invite.roomId, "members:changed", { roomId: invite.roomId });
    res.json({ roomId: invite.roomId, role: invite.role });
  }));

  // ---- Members ---------------------------------------------------------
  r.patch("/rooms/:id/members/:userId", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "members:manage");
    const { role } = parse(memberRoleSchema, req.body);
    const userId = req.params.userId as string;
    if (userId === access.ownerId) throw badRequest("The owner's role cannot be changed");
    const { count } = await db.membership.updateMany({ where: { roomId: access.roomId, userId }, data: { role } });
    if (!count) throw notFound("Member not found");
    await rt()?.roleChanged(access.roomId, userId, role);
    res.json({ ok: true });
  }));

  r.delete("/rooms/:id/members/:userId", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const roomId = req.params.id as string;
    const userId = req.params.userId as string;
    const access = await getAccess(db, roomId, me.id);
    if (!access) throw notFound("Room not found or you do not have access");
    const leavingSelf = userId === me.id;
    if (!leavingSelf && access.role !== "owner") throw forbidden("Only the room owner can remove people");
    if (userId === access.ownerId) throw badRequest("The owner cannot leave their own room. Delete it instead.");
    const { count } = await db.membership.deleteMany({ where: { roomId, userId } });
    if (!count) throw notFound("Member not found");
    await rt()?.kick(roomId, userId);
    res.json({ ok: true });
  }));

  // ---- Chat history ----------------------------------------------------
  r.get("/rooms/:id/messages", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "room:read");
    const limit = Math.min(Number(req.query.limit ?? 50) || 50, 100);
    const before = typeof req.query.before === "string" ? req.query.before : null;
    let cursorFilter = {};
    if (before) {
      const pivot = await db.message.findUnique({ where: { id: before } });
      if (pivot) {
        // Stable order by (createdAt, id).
        cursorFilter = { OR: [{ createdAt: { lt: pivot.createdAt } }, { createdAt: pivot.createdAt, id: { lt: pivot.id } }] };
      }
    }
    const rows = await db.message.findMany({
      where: { roomId: access.roomId, ...cursorFilter },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      include: { author: { select: { displayName: true } } },
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    res.json({
      messages: page.map((m) => ({ id: m.id, roomId: m.roomId, authorId: m.authorId, authorName: m.author.displayName, text: m.text, createdAt: m.createdAt.toISOString(), clientId: m.clientId })),
      hasMore,
    });
  }));

  // ---- ZIP export ------------------------------------------------------
  r.get("/rooms/:id/export.zip", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "file:read");
    const room = await db.room.findUniqueOrThrow({ where: { id: access.roomId } });
    const nodes = await db.file.findMany({ where: { roomId: room.id, deletedAt: null } });
    const paths = buildPaths(nodes.map((n) => ({ id: n.id, parentId: n.parentId, name: n.name, kind: n.kind as "file" | "folder" })));
    const zip = new JSZip();
    for (const n of nodes) {
      const p = paths.get(n.id)!;
      if (n.kind === "folder") zip.folder(p);
      else zip.file(p, await docs.text(n.id));
    }
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    const safe = room.name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "project";
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${safe}.zip"`);
    res.send(buf);
  }));

  return r;
}

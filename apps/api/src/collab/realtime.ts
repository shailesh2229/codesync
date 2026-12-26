import type { Server, Socket } from "socket.io";
import { can, colorFor, chatSendSchema, MAX_UPDATE_BYTES, type Action, type PresenceState, type Role } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { env } from "../env.js";
import { readCookie, resolveSession, type AuthUser } from "../auth/sessions.js";
import { getAccess } from "../rooms/access.js";
import { HttpError } from "../lib/http.js";
import type { DocManager } from "./docs.js";
import { listFiles } from "../files/service.js";

export interface SocketData {
  user: AuthUser;
  rooms: Map<string, Role>;
  /** By room. A plain object, so other copies of the API can read it. */
  presence: Record<string, PresenceState>;
}

type AppSocket = Socket<Record<string, (...args: any[]) => void>, Record<string, (...args: any[]) => void>, Record<string, never>, SocketData>;
type Ack = (res: unknown) => void;

const roomChannel = (roomId: string) => `room:${roomId}`;
const fileChannel = (fileId: string) => `file:${fileId}`;
const userChannel = (userId: string) => `user:${userId}`;
const sessionChannel = (sessionId: string) => `session:${sessionId}`;

function toBytes(v: unknown): Uint8Array | null {
  if (v instanceof Uint8Array) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  return null;
}

function fail(ack: Ack | undefined, err: unknown) {
  if (typeof ack !== "function") return;
  if (err instanceof HttpError) ack({ ok: false, error: err.message, code: err.code });
  else {
    console.error("[socket] error:", err instanceof Error ? err.message : err);
    ack({ ok: false, error: "Something went wrong", code: "internal" });
  }
}

export class Realtime {
  private extraHandlers: ((socket: AppSocket) => void)[] = [];
  private joinListeners: ((roomId: string, userId: string) => void)[] = [];
  private fileRoom = new Map<string, string>();
  /** Server-side participants (demo bots): roomId → userId → presence. */
  private virtual = new Map<string, Map<string, PresenceState>>();

  private shared = new Map<string, (...args: any[]) => unknown>();

  /** `clustered`: other copies of the API may be running, and people in one room can be connected to different ones. */
  constructor(public io: Server, private db: Db, private docs: DocManager, private clustered = false) {
    this.onEverywhere("files:forget", (ids: string[]) => {
      for (const id of ids) { this.fileRoom.delete(id); this.docs.forget(id); }
    });
    this.onEverywhere("virtual", (roomId: string, id: string, state: PresenceState | null) => {
      const room = this.virtual.get(roomId) ?? new Map<string, PresenceState>();
      if (state) this.virtual.set(roomId, room.set(id, state));
      else if (room.delete(id) && !room.size) this.virtual.delete(roomId);
    });
    this.onEverywhere("member:kick", (roomId: string, userId: string) => this.kickHere(roomId, userId));
    this.onEverywhere("member:role", (roomId: string, userId: string, role: Role) => this.roleHere(roomId, userId, role));
    this.onEverywhere("user:rename", (userId: string, name: string) => this.renameHere(userId, name));
  }

  /** Registers something every copy of the API must do for the people connected to it. */
  onEverywhere(name: string, fn: (...args: any[]) => unknown) {
    this.shared.set(name, fn);
    this.io.on(name as never, ((...args: unknown[]) => void Promise.resolve(fn(...args)).catch((e) => console.error(`[realtime] ${name}:`, e?.message))) as never);
  }

  /** Does it here, then asks the other copies to. */
  async everywhere(name: string, ...args: unknown[]) {
    if (this.clustered) this.io.serverSideEmit(name, ...args);
    await this.shared.get(name)?.(...args);
  }

  /** Connections in a channel, on every copy. A copy that doesn't answer has just stopped or been paused, and holds nobody. */
  async sockets(channel: string) {
    if (!this.clustered) return this.io.in(channel).fetchSockets();
    return this.io.in(channel).timeout(1500).fetchSockets().catch(() => this.io.local.in(channel).fetchSockets());
  }

  attach() {
    this.io.use(async (socket, next) => {
      try {
        const origin = socket.handshake.headers.origin;
        if (origin && !env.webOrigins.includes(origin)) return next(new Error("origin_not_allowed"));
        const token = readCookie(socket.handshake.headers.cookie, env.cookieName);
        const user = await resolveSession(this.db, token);
        if (!user) return next(new Error("unauthorized"));
        const data = socket.data as SocketData;
        data.user = user;
        data.rooms = new Map();
        data.presence = {};
        next();
      } catch (e) {
        next(e as Error);
      }
    });
    this.io.on("connection", (s) => this.onConnection(s as AppSocket));
  }

  /** Called after someone joins a room (used by the demo bots). */
  onJoin(fn: (roomId: string, userId: string) => void) {
    this.joinListeners.push(fn);
  }

  /** Shows or clears a server-side participant's cursor. */
  setVirtualPresence(roomId: string, state: PresenceState | null, userId?: string) {
    const id = state?.userId ?? userId!;
    const joined = !this.hasVirtual(roomId, id);
    if (!state && joined) return;
    void this.everywhere("virtual", roomId, id, state);
    if (state) {
      if (joined) this.emitRoom(roomId, "presence:join", { userId: id, displayName: state.displayName, color: state.color });
      this.io.to(roomChannel(roomId)).emit("presence:update", { ...state, socketId: `virtual:${id}` });
    } else {
      this.io.to(roomChannel(roomId)).emit("presence:leave", { socketId: `virtual:${id}`, userId: id });
    }
  }

  /** Whether a server-side participant is in the room, on this copy or another. */
  hasVirtual(roomId: string, userId: string) {
    return this.virtual.get(roomId)?.has(userId) ?? false;
  }

  /** Sends a server-originated document update to everyone with the file open. */
  relayFileUpdate(payload: { fileId: string; generation: number; update: Uint8Array; seq: number; authorId: string }) {
    this.io.to(fileChannel(payload.fileId)).emit("file:update", payload);
  }

  /** Real (socket-connected) people in a room. */
  async humansOnline(roomId: string): Promise<string[]> {
    const sockets = await this.sockets(roomChannel(roomId));
    return [...new Set(sockets.map((s) => (s.data as SocketData).user?.id).filter(Boolean) as string[])];
  }

  /** Lets feature modules add socket handlers. */
  use(handler: (socket: AppSocket) => void) {
    this.extraHandlers.push(handler);
  }

  /** Throws unless the socket joined the room with a role that allows `action`. */
  authorize(socket: AppSocket, roomId: string, action: Action): Role {
    const role = socket.data.rooms.get(roomId);
    if (!role) throw new HttpError(403, "Join the room first", "not_joined");
    if (!can(role, action)) throw new HttpError(403, action === "file:write" ? "You have read-only access in this room" : "You do not have permission to do that", "forbidden");
    return role;
  }

  private async fileInRoom(fileId: string, roomId: string): Promise<boolean> {
    const cached = this.fileRoom.get(fileId);
    if (cached) return cached === roomId;
    const f = await this.db.file.findUnique({ where: { id: fileId }, select: { roomId: true, deletedAt: true, kind: true } });
    if (!f || f.deletedAt || f.kind !== "file") return false;
    this.fileRoom.set(fileId, f.roomId);
    return f.roomId === roomId;
  }

  /** Deleted files: drops them from memory. */
  forgetFiles(ids: string[]) {
    void this.everywhere("files:forget", ids);
  }

  private onConnection(socket: AppSocket) {
    const user = socket.data.user;
    socket.join(userChannel(user.id));
    socket.join(sessionChannel(user.sessionId));

    socket.on("room:join", async (payload: { roomId?: string }, ack?: Ack) => {
      try {
        const roomId = String(payload?.roomId ?? "");
        const access = await getAccess(this.db, roomId, user.id);
        if (!access) throw new HttpError(404, "Room not found or you do not have access", "not_found");
        if (!access.member) {
          // Opening a public room records a viewer membership so it shows in recent rooms.
          await this.db.membership.upsert({
            where: { roomId_userId: { roomId, userId: user.id } },
            create: { roomId, userId: user.id, role: "viewer" },
            update: {},
          });
        }
        await this.db.membership.update({ where: { roomId_userId: { roomId, userId: user.id } }, data: { lastOpenedAt: new Date() } });
        socket.data.rooms.set(roomId, access.role);
        await socket.join(roomChannel(roomId));
        const [members, files, here] = await Promise.all([this.members(roomId), listFiles(this.db, roomId), this.whoIsHere(roomId, socket.id)]);
        socket.to(roomChannel(roomId)).emit("presence:join", { userId: user.id, displayName: user.displayName, color: colorFor(user.id) });
        ack?.({ ok: true, role: access.role, members, files, ...here });
        for (const fn of this.joinListeners) {
          try { fn(roomId, user.id); } catch { /* listeners must not break joins */ }
        }
      } catch (e) {
        fail(ack, e);
      }
    });

    socket.on("room:leave", async (payload: { roomId?: string }) => {
      const roomId = String(payload?.roomId ?? "");
      await this.leaveRoom(socket, roomId);
    });

    socket.on("file:sync", async (payload: { roomId: string; fileId: string; generation: number; stateVector: unknown }, ack?: Ack) => {
      try {
        const role = this.authorize(socket, payload.roomId, "file:read");
        if (!(await this.fileInRoom(payload.fileId, payload.roomId))) throw new HttpError(404, "File not found", "not_found");
        const sv = toBytes(payload.stateVector) ?? new Uint8Array([0]);
        const result = await this.docs.sync(payload.fileId, Number(payload.generation) || 0, sv);
        await socket.join(fileChannel(payload.fileId));
        ack?.({ ok: true, ...result, readOnly: !can(role, "file:write") });
      } catch (e) {
        fail(ack, e);
      }
    });

    socket.on("file:close", (payload: { fileId: string }) => {
      socket.leave(fileChannel(String(payload?.fileId ?? "")));
    });

    socket.on("file:update", async (payload: { roomId: string; fileId: string; generation: number; changeId: string; update: unknown }, ack?: Ack) => {
      try {
        this.authorize(socket, payload.roomId, "file:write");
        const update = toBytes(payload.update);
        if (!update || update.byteLength === 0) throw new HttpError(400, "Empty update", "bad_update");
        if (update.byteLength > MAX_UPDATE_BYTES) throw new HttpError(413, "That change is too large to sync at once", "too_large");
        const changeId = String(payload.changeId ?? "");
        if (!changeId || changeId.length > 80) throw new HttpError(400, "Missing change id", "bad_update");
        if (!(await this.fileInRoom(payload.fileId, payload.roomId))) throw new HttpError(404, "File not found", "not_found");
        const result = await this.docs.applyUpdate({ fileId: payload.fileId, generation: Number(payload.generation), changeId, update, authorId: user.id });
        ack?.({ ok: true, seq: result.seq, duplicate: result.duplicate });
        if (!result.duplicate) {
          // Relay to everyone with the file open (editors and viewers), not back to the sender.
          socket.to(fileChannel(payload.fileId)).emit("file:update", {
            fileId: payload.fileId, generation: Number(payload.generation), update, seq: result.seq, authorId: user.id,
          });
        }
      } catch (e) {
        fail(ack, e);
      }
    });

    socket.on("presence:update", (payload: Partial<PresenceState> & { roomId: string }) => {
      const roomId = String(payload?.roomId ?? "");
      if (!socket.data.rooms.has(roomId)) return;
      const state: PresenceState = {
        userId: user.id,
        displayName: user.displayName,
        color: colorFor(user.id),
        fileId: typeof payload.fileId === "string" ? payload.fileId.slice(0, 64) : null,
        anchor: typeof payload.anchor === "string" ? payload.anchor.slice(0, 512) : null,
        head: typeof payload.head === "string" ? payload.head.slice(0, 512) : null,
        typing: Boolean(payload.typing),
      };
      socket.data.presence[roomId] = state;
      socket.to(roomChannel(roomId)).volatile.emit("presence:update", { ...state, socketId: socket.id });
    });

    socket.on("chat:send", async (payload: unknown, ack?: Ack) => {
      try {
        const parsed = chatSendSchema.safeParse(payload);
        if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid message", "validation");
        const { roomId, text, clientId } = parsed.data;
        this.authorize(socket, roomId, "chat:send");
        let message = await this.db.message.findUnique({ where: { authorId_clientId: { authorId: user.id, clientId } } });
        let created = false;
        if (!message) {
          try {
            message = await this.db.message.create({ data: { roomId, authorId: user.id, text, clientId } });
            created = true;
          } catch {
            message = await this.db.message.findUnique({ where: { authorId_clientId: { authorId: user.id, clientId } } });
          }
        }
        if (!message) throw new HttpError(500, "Could not save message");
        const out = { id: message.id, roomId, authorId: user.id, authorName: user.displayName, text: message.text, createdAt: message.createdAt.toISOString(), clientId };
        ack?.({ ok: true, message: out });
        if (created) socket.to(roomChannel(roomId)).emit("chat:message", out);
      } catch (e) {
        fail(ack, e);
      }
    });

    socket.on("call:signal", async (payload: { roomId: string; to: string; kind: string; data?: unknown }) => {
      try {
        this.authorize(socket, payload.roomId, "room:read");
        const allowed = ["offer", "answer", "candidate", "hangup", "ring", "decline", "accept"];
        if (!allowed.includes(payload.kind)) return;
        const targets = await this.sockets(roomChannel(payload.roomId));
        for (const t of targets) {
          if ((t.data as SocketData).user?.id === payload.to) {
            t.emit("call:signal", { roomId: payload.roomId, from: user.id, fromName: user.displayName, kind: payload.kind, data: payload.data });
          }
        }
      } catch {
        /* ignore */
      }
    });

    for (const h of this.extraHandlers) h(socket);

    socket.on("disconnecting", () => {
      for (const roomId of socket.data.rooms.keys()) this.announceLeave(socket, roomId);
    });
  }

  private announceLeave(socket: AppSocket, roomId: string) {
    socket.to(roomChannel(roomId)).emit("presence:leave", { socketId: socket.id, userId: socket.data.user.id });
  }

  private async leaveRoom(socket: AppSocket, roomId: string) {
    if (!socket.data.rooms.has(roomId)) return;
    this.announceLeave(socket, roomId);
    socket.data.rooms.delete(roomId);
    delete socket.data.presence[roomId];
    await socket.leave(roomChannel(roomId));
    for (const ch of socket.rooms) if (ch.startsWith("file:")) {
      const fileId = ch.slice(5);
      if (this.fileRoom.get(fileId) === roomId) await socket.leave(ch);
    }
  }

  async members(roomId: string) {
    const ms = await this.db.membership.findMany({ where: { roomId }, include: { user: { select: { id: true, displayName: true } } }, orderBy: { joinedAt: "asc" } });
    return ms.map((m) => ({ userId: m.userId, displayName: m.user.displayName, role: m.role as Role, color: colorFor(m.userId) }));
  }

  /** Everyone in the room, and where their cursors are. */
  private async whoIsHere(roomId: string, exceptSocketId: string) {
    const presence: (PresenceState & { socketId: string })[] = [], online = new Set<string>();
    for (const [id, p] of this.virtual.get(roomId) ?? []) { online.add(id); presence.push({ ...p, socketId: `virtual:${id}` }); }
    for (const s of await this.sockets(roomChannel(roomId))) {
      const data = s.data as SocketData, p = data.presence?.[roomId];
      if (data.user) online.add(data.user.id);
      if (p && s.id !== exceptSocketId) presence.push({ ...p, socketId: s.id });
    }
    return { online: [...online], presence };
  }

  /** Saves and broadcasts a chat message from a server-side participant. */
  async postMessage(roomId: string, author: { id: string; displayName: string }, text: string) {
    const clientId = `srv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const m = await this.db.message.create({ data: { roomId, authorId: author.id, text, clientId } });
    this.emitRoom(roomId, "chat:message", { id: m.id, roomId, authorId: author.id, authorName: author.displayName, text, createdAt: m.createdAt.toISOString(), clientId });
  }

  emitRoom(roomId: string, event: string, payload: unknown) {
    this.io.to(roomChannel(roomId)).emit(event, payload);
  }

  emitUser(userId: string, event: string, payload: unknown) {
    this.io.to(userChannel(userId)).emit(event, payload);
  }

  /** Sign-out revokes access for open connections. */
  disconnectSession(sessionId: string) {
    this.io.in(sessionChannel(sessionId)).emit("session:ended", { reason: "signed_out" });
    this.io.in(sessionChannel(sessionId)).disconnectSockets(true);
  }

  disconnectUser(userId: string, reason = "password_changed") {
    this.io.in(userChannel(userId)).emit("session:ended", { reason });
    this.io.in(userChannel(userId)).disconnectSockets(true);
  }

  renameUser(userId: string, displayName: string) {
    void this.everywhere("user:rename", userId, displayName);
  }

  private renameHere(userId: string, displayName: string) {
    for (const [, s] of this.io.sockets.sockets) {
      const data = s.data as SocketData;
      if (data.user?.id !== userId) continue;
      data.user.displayName = displayName;
      for (const [roomId, p] of Object.entries(data.presence)) {
        p.displayName = displayName;
        s.to(roomChannel(roomId)).emit("presence:update", { ...p, socketId: s.id });
      }
      for (const roomId of data.rooms.keys()) this.emitRoom(roomId, "members:changed", { roomId });
    }
  }

  /** Removes a member's live access immediately. */
  async kick(roomId: string, userId: string) {
    await this.everywhere("member:kick", roomId, userId);
    this.emitRoom(roomId, "members:changed", { roomId });
  }

  private async kickHere(roomId: string, userId: string) {
    for (const s of [...this.io.sockets.sockets.values()] as AppSocket[]) {
      if (s.data.user?.id !== userId || !s.data.rooms.has(roomId)) continue;
      s.emit("room:removed", { roomId });
      await this.leaveRoom(s, roomId);
    }
  }

  async roleChanged(roomId: string, userId: string, role: Role) {
    await this.everywhere("member:role", roomId, userId, role);
    this.emitRoom(roomId, "members:changed", { roomId });
  }

  private roleHere(roomId: string, userId: string, role: Role) {
    for (const [, s] of this.io.sockets.sockets) {
      const data = s.data as SocketData;
      if (data.user?.id === userId && data.rooms.has(roomId)) {
        data.rooms.set(roomId, role);
        s.emit("room:role", { roomId, role });
      }
    }
  }

  async roomVisibilityChanged(roomId: string, visibility: string) {
    if (visibility !== "private") return;
    // Implicit viewers of a public room keep a membership row, so nobody loses access here.
    this.emitRoom(roomId, "room:updated", { roomId });
  }
}

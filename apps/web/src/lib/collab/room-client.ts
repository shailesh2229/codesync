import { io, type Socket } from "socket.io-client";
import type {
  ChatMessage, FileSummary, InterviewState, MemberSummary, PresenceState, Role, RunResult,
} from "@codesync/shared";
import { API_ORIGIN } from "../config";
import { api } from "../api";
import { Emitter, Store, uid } from "./store";
import { FileSession } from "./file-session";

export type ConnState = "connecting" | "connected" | "reconnecting" | "offline" | "unauthorized" | "denied" | "removed" | "deleted";

export interface PendingMessage extends ChatMessage { pending?: boolean; failed?: boolean }
export type RemotePresence = PresenceState & { socketId: string };

export interface RoomState {
  conn: ConnState;
  attempt: number;
  error: string | null;
  role: Role | null;
  members: MemberSummary[];
  online: string[];
  files: FileSummary[];
  presence: Record<string, RemotePresence>;
  messages: PendingMessage[];
  hasMoreMessages: boolean;
  unread: number;
  interview: InterviewState | null;
  clockOffset: number;
  runs: RunResult[];
  socketId: string | null;
}

type Events = {
  "file:rebind": { fileId: string; generation: number; restoredFrom?: string; by?: string };
  "files:changed": { by?: string; deleted?: string[] };
  "history:changed": { fileId: string };
  "run:execute": { runId: string; source: string; functionName: string; tests: { id: string; input: string }[]; limits: { wallClockMs: number; outputBytes: number } };
  "run:cancel": { runId: string };
  "call:signal": { roomId: string; from: string; fromName: string; kind: string; data?: unknown };
  "room:updated": { name?: string; visibility?: string };
  "members:changed": object;
  "chat:message": ChatMessage;
};

export class RoomClient {
  readonly store: Store<RoomState>;
  readonly events = new Emitter<Events>();
  socket: Socket | null = null;
  private sessions = new Map<string, FileSession>();
  private chatVisible = true;
  private presenceTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPresence: Partial<PresenceState> | null = null;

  constructor(readonly roomId: string, readonly me: { id: string; displayName: string }) {
    this.store = new Store<RoomState>({
      conn: "connecting", attempt: 0, error: null, role: null, members: [], online: [], files: [], presence: {},
      messages: [], hasMoreMessages: false, unread: 0, interview: null, clockOffset: 0, runs: [], socketId: null,
    });
  }

  connect() {
    const socket = io(API_ORIGIN, {
      withCredentials: true,
      transports: ["websocket"],
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
    });
    this.socket = socket;

    socket.on("connect", () => void this.join());
    socket.on("disconnect", (reason) => {
      for (const s of this.sessions.values()) s.onDisconnect();
      const conn = this.store.get().conn;
      if (["unauthorized", "denied", "removed", "deleted"].includes(conn)) return;
      this.store.set({ conn: reason === "io client disconnect" ? "offline" : "reconnecting", presence: {}, socketId: null });
    });
    socket.io.on("reconnect_attempt", (n) => this.store.set({ attempt: n, conn: "reconnecting" }));
    socket.on("connect_error", (err) => {
      if (err.message === "unauthorized") {
        socket.disconnect();
        this.store.set({ conn: "unauthorized" });
      } else {
        this.store.set((s) => ({ conn: s.conn === "connecting" ? "connecting" : "reconnecting" }));
      }
    });
    socket.on("session:ended", () => this.store.set({ conn: "unauthorized" }));
    socket.on("room:removed", ({ roomId }: { roomId: string }) => {
      if (roomId === this.roomId) {
        this.store.set({ conn: "removed" });
        socket.disconnect();
      }
    });
    socket.on("room:deleted", ({ roomId }: { roomId: string }) => {
      if (roomId === this.roomId) {
        this.store.set({ conn: "deleted" });
        socket.disconnect();
      }
    });
    socket.on("room:role", ({ roomId, role }: { roomId: string; role: Role }) => {
      if (roomId !== this.roomId) return;
      this.store.set({ role });
      for (const s of this.sessions.values()) void s.sync();
    });
    socket.on("room:updated", (p: Events["room:updated"]) => this.events.emit("room:updated", p));
    socket.on("members:changed", () => void this.refreshMembers());

    socket.on("presence:join", (p: { userId: string }) => {
      this.store.set((s) => ({ online: s.online.includes(p.userId) ? s.online : [...s.online, p.userId] }));
      void this.refreshMembers();
      // Re-announce so the newcomer sees this cursor right away.
      if (this.lastPresence) this.sendPresence(this.lastPresence, true);
    });
    socket.on("presence:leave", (p: { socketId: string; userId: string }) => {
      this.store.set((s) => {
        const presence = { ...s.presence };
        delete presence[p.socketId];
        const stillHere = Object.values(presence).some((x) => x.userId === p.userId);
        return { presence, online: stillHere ? s.online : s.online.filter((u) => u !== p.userId) };
      });
      void this.refreshOnline();
    });
    socket.on("presence:update", (p: RemotePresence) => {
      this.store.set((s) => ({ presence: { ...s.presence, [p.socketId]: p }, online: s.online.includes(p.userId) ? s.online : [...s.online, p.userId] }));
    });

    socket.on("file:update", (p: { fileId: string; generation: number; update: ArrayBuffer }) => {
      this.sessions.get(p.fileId)?.applyRemote(p.generation, new Uint8Array(p.update));
    });
    socket.on("file:rebind", (p: Events["file:rebind"]) => {
      this.sessions.get(p.fileId)?.rebind(p.generation, { restoredFrom: p.restoredFrom, by: p.by });
      this.events.emit("file:rebind", p);
    });
    socket.on("files:changed", (p: { files: FileSummary[]; by?: string; deleted?: string[] }) => {
      this.store.set({ files: p.files });
      for (const id of p.deleted ?? []) this.closeFile(id);
      this.events.emit("files:changed", p);
    });
    socket.on("history:changed", (p: { fileId: string }) => this.events.emit("history:changed", p));

    socket.on("chat:message", (m: ChatMessage) => {
      this.store.set((s) => ({
        messages: s.messages.some((x) => x.id === m.id) ? s.messages : [...s.messages, m],
        unread: this.chatVisible ? s.unread : s.unread + 1,
      }));
      this.events.emit("chat:message", m);
    });

    socket.on("interview:state", (i: InterviewState) => this.setInterview(i));
    socket.on("run:result", (r: RunResult) => this.upsertRun(r));
    socket.on("run:execute", (p: Events["run:execute"]) => this.events.emit("run:execute", p));
    socket.on("run:cancel", (p: Events["run:cancel"]) => this.events.emit("run:cancel", p));
    socket.on("call:signal", (p: Events["call:signal"]) => this.events.emit("call:signal", p));

    window.addEventListener("online", this.onOnline);
  }

  private onOnline = () => {
    if (this.socket && !this.socket.connected) this.socket.connect();
  };

  private async join() {
    const socket = this.socket!;
    const res = await socket.timeout(10_000).emitWithAck("room:join", { roomId: this.roomId }).catch(() => null);
    if (!res) return this.store.set({ conn: "reconnecting" });
    if (!res.ok) {
      this.store.set({ conn: "denied", error: res.error });
      socket.disconnect();
      return;
    }
    const presence: Record<string, RemotePresence> = {};
    for (const p of res.presence as RemotePresence[]) presence[p.socketId] = p;
    this.store.set({ conn: "connected", attempt: 0, error: null, role: res.role, members: res.members, online: res.online, files: res.files, presence, socketId: socket.id ?? null });
    // Reconcile every open file: exchange state vectors and send what is missing.
    await Promise.all([...this.sessions.values()].map((s) => s.sync()));
    if (this.lastPresence) this.sendPresence(this.lastPresence, true);
    void this.loadInitial();
  }

  private loaded = false;
  private async loadInitial() {
    const [msgs, interview, runs] = await Promise.all([
      api<{ messages: ChatMessage[]; hasMore: boolean }>(`/rooms/${this.roomId}/messages?limit=50`).catch(() => null),
      api<{ interview: InterviewState | null }>(`/rooms/${this.roomId}/interview`).catch(() => null),
      api<{ runs: RunResult[] }>(`/rooms/${this.roomId}/runs`).catch(() => null),
    ]);
    this.store.set((s) => {
      const pending = s.messages.filter((m) => m.pending || m.failed);
      const merged = msgs ? [...msgs.messages, ...pending.filter((p) => !msgs.messages.some((m) => m.clientId === p.clientId))] : s.messages;
      return {
        messages: merged,
        hasMoreMessages: msgs?.hasMore ?? s.hasMoreMessages,
        runs: runs?.runs ?? s.runs,
        unread: this.loaded ? s.unread : 0,
      };
    });
    if (interview) this.setInterview(interview.interview);
    this.loaded = true;
  }

  async loadOlderMessages() {
    const first = this.store.get().messages.find((m) => !m.pending);
    if (!first) return;
    const res = await api<{ messages: ChatMessage[]; hasMore: boolean }>(`/rooms/${this.roomId}/messages?limit=50&before=${first.id}`);
    this.store.set((s) => ({ messages: [...res.messages, ...s.messages], hasMoreMessages: res.hasMore }));
  }

  private async refreshMembers() {
    const res = await api<{ members: MemberSummary[] }>(`/rooms/${this.roomId}`).catch(() => null);
    if (res) this.store.set({ members: res.members.map((m) => ({ userId: m.userId, displayName: m.displayName, role: m.role, color: m.color })) });
  }

  private async refreshOnline() {
    /* presence:leave already updates online; kept for future server-driven refresh */
  }

  setInterview(i: InterviewState | null) {
    const clockOffset = i ? Date.parse(i.serverNow) - Date.now() : 0;
    this.store.set({ interview: i, clockOffset });
  }

  upsertRun(r: RunResult) {
    this.store.set((s) => {
      const idx = s.runs.findIndex((x) => x.id === r.id);
      const runs = idx === -1 ? [r, ...s.runs] : s.runs.map((x) => (x.id === r.id ? { ...x, ...r, tests: r.tests ?? x.tests } : x));
      return { runs: runs.slice(0, 30) };
    });
  }

  setChatVisible(visible: boolean) {
    this.chatVisible = visible;
    if (visible) this.store.set({ unread: 0 });
  }

  async sendChat(text: string, clientId = uid()) {
    const optimistic: PendingMessage = {
      id: `pending-${clientId}`, roomId: this.roomId, authorId: this.me.id, authorName: this.me.displayName, text,
      createdAt: new Date().toISOString(), clientId, pending: true,
    };
    this.store.set((s) => ({ messages: [...s.messages.filter((m) => m.clientId !== clientId), optimistic] }));
    const res = this.socket?.connected
      ? await this.socket.timeout(8000).emitWithAck("chat:send", { roomId: this.roomId, text, clientId }).catch(() => null)
      : null;
    this.store.set((s) => ({
      messages: s.messages.map((m) => (m.clientId === clientId && m.pending ? (res?.ok ? { ...res.message } : { ...m, pending: false, failed: true }) : m)),
    }));
    return res?.ok ? null : res?.error ?? "Not sent. Check your connection and retry.";
  }

  openFile(file: FileSummary): FileSession {
    let s = this.sessions.get(file.id);
    if (!s) {
      s = new FileSession(() => this.socket, this.roomId, file.id, file.generation);
      this.sessions.set(file.id, s);
      void s.sync();
    }
    return s;
  }

  getSession(fileId: string) {
    return this.sessions.get(fileId);
  }

  closeFile(fileId: string) {
    this.sessions.get(fileId)?.destroy();
    this.sessions.delete(fileId);
  }

  anyUnsaved() {
    return [...this.sessions.values()].some((s) => s.hasUnsaved());
  }

  /** Throttled presence broadcast (cursor and selection as Yjs relative positions). */
  sendPresence(p: Partial<PresenceState>, immediate = false) {
    this.lastPresence = { ...this.lastPresence, ...p };
    if (immediate) {
      if (this.presenceTimer) clearTimeout(this.presenceTimer);
      this.presenceTimer = null;
      this.socket?.emit("presence:update", { roomId: this.roomId, ...this.lastPresence });
      return;
    }
    if (this.presenceTimer) return;
    this.presenceTimer = setTimeout(() => {
      this.presenceTimer = null;
      this.socket?.emit("presence:update", { roomId: this.roomId, ...this.lastPresence });
    }, 60);
  }

  signal(to: string, kind: string, data?: unknown) {
    this.socket?.emit("call:signal", { roomId: this.roomId, to, kind, data });
  }

  reportRun(payload: unknown) {
    this.socket?.emit("run:report", payload);
  }

  reconnectNow() {
    if (this.socket && !this.socket.connected) this.socket.connect();
  }

  destroy() {
    window.removeEventListener("online", this.onOnline);
    for (const s of this.sessions.values()) s.destroy();
    this.sessions.clear();
    this.socket?.emit("room:leave", { roomId: this.roomId });
    this.socket?.disconnect();
    this.socket = null;
  }
}

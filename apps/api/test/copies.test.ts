import pg from "pg";
import request from "supertest";
import type { AddressInfo } from "node:net";
import type { Socket } from "socket.io-client";
import * as Y from "yjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { connect, db, emit, once, resetDb, signUp } from "./helpers.js";

/** Two copies of the API on one database, the way a host that scales out runs them. */
async function copy() {
  const cluster = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  const server = createApp(db, { cluster });
  await server.start(0);
  const url = `http://localhost:${(server.http.address() as AddressInfo).port}`;
  return { server, url, stop: async () => { await server.stop(); await cluster.end(); } };
}
type Copy = Awaited<ReturnType<typeof copy>>;
let a: Copy, b: Copy;
const sockets: Socket[] = [];
const until = async (what: string, ok: () => unknown) => {
  for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`never happened: ${what}`);
};
const edit = (doc: Y.Doc, at: number, text: string) => { const v = Y.encodeStateVector(doc); doc.getText("content").insert(at, text); return Y.encodeStateAsUpdate(doc, v); };
let n = 0;

beforeAll(async () => {
  await resetDb();
  [a, b] = await Promise.all([copy(), copy()]);
  // They find each other within a heartbeat.
  await until("both copies see each other", async () => (await a.server.io.serverSideEmitWithAck("nobody").then(() => 1, () => 0), await a.server.io.of("/").adapter.serverCount()) === 2);
});
beforeEach(resetDb);
afterAll(async () => { for (const s of sockets) s.close(); await a.stop(); await b.stop(); await db.$disconnect(); });

/** Ann is connected to the first copy and Ben to the second, in the same room with the same file open. */
async function pair() {
  const ann = await signUp(a.server.app, "Ann"), ben = await signUp(b.server.app, "Ben");
  const roomId = (await ann.agent.post("/api/v1/rooms").send({ name: "Pair" })).body.room.id as string;
  await db.membership.create({ data: { roomId, userId: ben.user.id, role: "editor" } });
  const sa = await connect(a.url, ann.cookie), sb = await connect(b.url, ben.cookie);
  sockets.push(sa, sb);
  const joined = await emit(sa, "room:join", { roomId });
  const file = joined.files.find((f: { kind: string; name: string }) => f.kind === "file" && f.name.endsWith(".js"));
  const open = async (s: Socket) => {
    const doc = new Y.Doc(), r = await emit(s, "file:sync", { roomId, fileId: file.id, generation: file.generation, stateVector: new Uint8Array([0]) });
    Y.applyUpdate(doc, new Uint8Array(r.update));
    s.on("file:update", (p: { update: ArrayBuffer }) => Y.applyUpdate(doc, new Uint8Array(p.update)));
    return doc;
  };
  const send = (s: Socket, update: Uint8Array) => emit(s, "file:update", { roomId, fileId: file.id, generation: file.generation, changeId: `c${n++}`, update });
  return { ann, ben, roomId, file, sa, sb, open, send };
}
const text = (d: Y.Doc) => d.getText("content").toString();

describe("two copies of the API", () => {
  it("shows who is here, chat and edits across copies", async () => {
    const p = await pair();
    p.sa.emit("presence:update", { roomId: p.roomId, fileId: p.file.id, typing: true });
    await new Promise((r) => setTimeout(r, 50));
    const joined = await emit(p.sb, "room:join", { roomId: p.roomId });
    expect(joined.online.sort()).toEqual([p.ann.user.id, p.ben.user.id].sort());
    expect(joined.presence).toMatchObject([{ userId: p.ann.user.id, fileId: p.file.id }]);

    const [da, dbn] = [await p.open(p.sa), await p.open(p.sb)];
    const heard = once(p.sa, "chat:message");
    await emit(p.sb, "chat:send", { roomId: p.roomId, text: "hello from the other copy", clientId: "x1" });
    expect((await heard).text).toBe("hello from the other copy");

    await Promise.all([p.send(p.sa, edit(da, 0, "// ann\n")), p.send(p.sb, edit(dbn, 0, "// ben\n"))]);
    await until("both screens show both lines", () => text(da) === text(dbn) && /ann/.test(text(da)) && /ben/.test(text(da)));
  });

  it("never loses an edit when both copies write and tidy the same file at once", async () => {
    const p = await pair();
    await db.room.update({ where: { id: p.roomId }, data: { recordPlayback: false } }); // so tidying deletes journal entries
    await emit(p.sb, "room:join", { roomId: p.roomId });
    const [da, dbn] = [await p.open(p.sa), await p.open(p.sb)];
    const work: Promise<{ ok: boolean }>[] = [];
    for (let i = 0; i < 40; i++) {
      work.push(p.send(p.sa, edit(da, 0, `a${i};`)), p.send(p.sb, edit(dbn, 0, `b${i};`)));
      if (i % 8 === 3) work.push((i % 16 === 3 ? a : b).server.docs.compact(p.file.id).then(() => ({ ok: true })));
      if (i % 5 === 0) await new Promise((r) => setTimeout(r, 5));
    }
    expect((await Promise.all(work)).every((r) => r.ok)).toBe(true);
    a.server.docs.resetMemory();
    const [saved, other] = [await a.server.docs.text(p.file.id), await b.server.docs.text(p.file.id)];
    expect(other).toBe(saved);
    for (let i = 0; i < 40; i++) { expect(saved).toContain(`a${i};`); expect(saved).toContain(`b${i};`); }
    await until("both screens match what was saved", () => text(da) === saved && text(dbn) === saved);
  });

  it("follows a restore, a role change and a removal made through the other copy", async () => {
    const p = await pair();
    await emit(p.sb, "room:join", { roomId: p.roomId });
    const doc = await p.open(p.sb);
    const { generation } = await a.server.docs.restore(p.file.id, "restored");
    expect((await p.send(p.sb, edit(doc, 0, "late"))) as unknown).toMatchObject({ ok: false, code: "stale_generation" });
    expect(await b.server.docs.text(p.file.id)).toBe("restored");
    p.file.generation = generation;

    const role = once(p.sb, "room:role");
    expect((await p.ann.agent.patch(`/api/v1/rooms/${p.roomId}/members/${p.ben.user.id}`).send({ role: "viewer" })).status).toBeLessThan(300);
    expect((await role).role).toBe("viewer");
    expect((await p.send(p.sb, new Uint8Array([0, 0]))) as unknown).toMatchObject({ ok: false, code: "forbidden" });

    const removed = once(p.sb, "room:removed");
    expect((await p.ann.agent.delete(`/api/v1/rooms/${p.roomId}/members/${p.ben.user.id}`)).status).toBeLessThan(300);
    await removed;
    expect((await emit(p.sb, "chat:send", { roomId: p.roomId, text: "still here?", clientId: "x2" })).ok).toBe(false);
  });

  it("runs code in the person's own browser when the request lands on the other copy", async () => {
    const p = await pair();
    const job = once(p.sa, "run:execute");
    const r = await request(b.server.app).post("/api/v1/runs").set("Cookie", p.ann.cookie).send({ roomId: p.roomId, fileId: p.file.id, withTests: false, socketId: p.sa.id });
    expect(r.status, r.text).toBeLessThan(300);
    const { runId } = await job;
    p.sa.emit("run:report", { runId, status: "succeeded", stdout: "ok", durationMs: 3 });
    await until("the result is saved", async () => (await db.execution.findUnique({ where: { id: runId } }))?.status === "succeeded");
  });

  it("plays the demo script once when two copies see someone join together", async () => {
    const guest = await signUp(a.server.app, "Visitor");
    const { roomId } = (await guest.agent.post("/api/v1/demo/start").send({ scenario: "collab" })).body;
    const [s1, s2] = [await connect(a.url, guest.cookie), await connect(b.url, guest.cookie)];
    sockets.push(s1, s2);
    await Promise.all([emit(s1, "room:join", { roomId }), emit(s2, "room:join", { roomId })]);
    await until("the teammate says hello", () => db.message.count({ where: { roomId } }));
    await new Promise((r) => setTimeout(r, 800));
    expect(await db.message.count({ where: { roomId } })).toBe(1);
  });
});

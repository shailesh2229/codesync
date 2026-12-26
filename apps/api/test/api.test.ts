import { vi, afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import request from "supertest";
import { connect, db, emit, mailLink, once, resetDb, signUp, startServer } from "./helpers.js";
import { env } from "../src/env.js";

let ctx: Awaited<ReturnType<typeof startServer>>;
const app = () => ctx.server.http;

beforeAll(async () => { ctx = await startServer(); });
afterAll(async () => { await ctx.server.stop(); await db.$disconnect(); });
beforeEach(async () => { await resetDb(); ctx.server.docs.resetMemory(); });

async function roomWithFile(owner: Awaited<ReturnType<typeof signUp>>, visibility = "private") {
  const room = (await owner.agent.post("/api/v1/rooms").send({ name: "R", visibility, template: "blank" })).body.room;
  const files = (await owner.agent.get(`/api/v1/rooms/${room.id}/files`)).body.files;
  return { roomId: room.id as string, fileId: files[0].id as string };
}

/** Produces a Yjs update that inserts text, as a browser would. */
function edit(base: Y.Doc, index: number, text: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(base));
  const before = Y.encodeStateVector(doc);
  doc.getText("content").insert(index, text);
  return { doc, update: Y.encodeStateAsUpdate(doc, before) };
}

describe("accounts", () => {
  it("rejects duplicate emails and wrong passwords", async () => {
    await signUp(app(), "Ada");
    const again = await signUp(app(), "Ada").catch((e) => e.message);
    expect(again).toContain("409");
    const { agent } = await signUp(app(), "Bob");
    const bad = await agent.post("/api/v1/auth/login").send({ email: "ada@test.dev", password: "nope nope" });
    expect(bad.status).toBe(401);
  });

  it("sign-out revokes the session and closes open sockets", async () => {
    const ada = await signUp(app(), "Ada");
    const s = await connect(ctx.url, ada.cookie);
    const ended = once(s, "session:ended");
    await ada.agent.post("/api/v1/auth/logout");
    expect((await ended).reason).toBe("signed_out");
    expect((await ada.agent.get("/api/v1/auth/me")).status).toBe(401);
    await new Promise((r) => setTimeout(r, 50));
    expect(s.connected).toBe(false);
    await expect(connect(ctx.url, ada.cookie)).rejects.toThrow();
  });

  it("resets a password through the dev mailbox and revokes old sessions", async () => {
    const ada = await signUp(app(), "Ada");
    await ada.agent.post("/api/v1/auth/forgot").send({ email: "ada@test.dev" });
    const token = await mailLink(ada.agent, "ada@test.dev", "/reset#");
    expect((await ada.agent.post("/api/v1/auth/reset").send({ token, password: "new password 2" })).status).toBe(200);
    expect((await ada.agent.get("/api/v1/auth/me")).status).toBe(401);
    expect((await ada.agent.post("/api/v1/auth/reset").send({ token, password: "again again 3" })).status).toBe(400);
    // The new password works; resetting also confirmed the address.
    const login = await request.agent(app()).post("/api/v1/auth/login").send({ email: "ada@test.dev", password: "new password 2" });
    expect(login.status).toBe(200);
    expect(login.body.user.emailVerified).toBe(true);
  });

  it("rejects expired reset links", async () => {
    const ada = await signUp(app(), "Ada");
    await ada.agent.post("/api/v1/auth/forgot").send({ email: "ada@test.dev" });
    const token = await mailLink(ada.agent, "ada@test.dev", "/reset#");
    await db.passwordReset.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await ada.agent.post("/api/v1/auth/reset").send({ token, password: "new password 2" });
    expect(r.status).toBe(400);
    expect((await ada.agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("verifies email addresses with a single-use link", async () => {
    const ada = await signUp(app(), "Ada");
    expect((await ada.agent.get("/api/v1/auth/me")).body.user.emailVerified).toBe(false);
    const token = await mailLink(ada.agent, "ada@test.dev", "/verify#");
    expect((await ada.agent.post("/api/v1/auth/verify").send({ token })).status).toBe(200);
    expect((await ada.agent.get("/api/v1/auth/me")).body.user.emailVerified).toBe(true);
    expect((await ada.agent.post("/api/v1/auth/verify").send({ token })).status).toBe(400);
  });

  it("signs out every device", async () => {
    const ada = await signUp(app(), "Ada");
    const laptop = request.agent(app());
    expect((await laptop.post("/api/v1/auth/login").send({ email: "ada@test.dev", password: "correct horse 1" })).status).toBe(200);
    const s = await connect(ctx.url, ada.cookie);
    const ended = once(s, "session:ended");
    const r = await laptop.post("/api/v1/auth/logout-all");
    expect(r.body.sessions).toBe(2);
    expect((await ended).reason).toBe("signed_out_everywhere");
    expect((await ada.agent.get("/api/v1/auth/me")).status).toBe(401);
    expect((await laptop.get("/api/v1/auth/me")).status).toBe(401);
    s.close();
  });

  it("lets guests work and upgrade to an account, keeping their rooms", async () => {
    const guest = request.agent(app());
    const g = await guest.post("/api/v1/auth/guest").send({ displayName: "Visitor" });
    expect(g.status).toBe(201);
    expect(g.body.user).toMatchObject({ isGuest: true, email: null });
    const room = (await guest.post("/api/v1/rooms").send({ name: "Mine", visibility: "private", template: "blank" })).body.room;
    expect((await db.room.findUnique({ where: { id: room.id } }))?.expiresAt).not.toBeNull();
    const up = await guest.post("/api/v1/auth/upgrade").send({ email: "vis@test.dev", password: "correct horse 1", displayName: "Visitor" });
    expect(up.status).toBe(200);
    expect(up.body.user).toMatchObject({ isGuest: false, email: "vis@test.dev" });
    expect((await db.room.findUnique({ where: { id: room.id } }))?.expiresAt).toBeNull();
    expect((await guest.get("/api/v1/rooms")).body.rooms).toHaveLength(1);
  });

  it("offers GitHub sign-in only when configured, with a state cookie", async () => {
    expect((await request(app()).get("/api/v1/auth/providers")).body.github).toBe(false);
    expect((await request(app()).get("/api/v1/auth/github/start")).status).toBe(404);
    const saved = { id: env.githubClientId, secret: env.githubClientSecret };
    Object.assign(env, { githubClientId: "test-client", githubClientSecret: "test-secret" });
    try {
      const r = await request(app()).get("/api/v1/auth/github/start?next=/room/abc");
      expect(r.status).toBe(302);
      expect(r.headers.location).toContain("https://github.com/login/oauth/authorize");
      expect(r.headers.location).toContain("client_id=test-client");
      expect(String(r.headers["set-cookie"])).toContain("HttpOnly");
      // A callback without the matching state cookie is refused.
      const cb = await request(app()).get("/api/v1/auth/github/callback?code=x&state=forged");
      expect(cb.headers.location).toContain("/login?error=github_state");
    } finally {
      Object.assign(env, { githubClientId: saved.id, githubClientSecret: saved.secret });
    }
  });
});

describe("room isolation and roles", () => {
  it("hides private rooms from non-members over HTTP and sockets", async () => {
    const ada = await signUp(app(), "Ada");
    const eve = await signUp(app(), "Eve");
    const { roomId, fileId } = await roomWithFile(ada);
    expect((await eve.agent.get(`/api/v1/rooms/${roomId}`)).status).toBe(404);
    expect((await eve.agent.get(`/api/v1/rooms/${roomId}/files`)).status).toBe(404);
    expect((await eve.agent.get(`/api/v1/files/${fileId}/content`)).status).toBe(404);
    expect((await eve.agent.patch(`/api/v1/files/${fileId}`).send({ name: "x.js" })).status).toBe(404);
    const s = await connect(ctx.url, eve.cookie);
    expect((await emit(s, "room:join", { roomId })).ok).toBe(false);
    expect((await emit(s, "file:sync", { roomId, fileId, generation: 1, stateVector: new Uint8Array([0]) })).ok).toBe(false);
    s.close();
  });

  it("lets invited viewers read but not write, and revokes links", async () => {
    const ada = await signUp(app(), "Ada");
    const vic = await signUp(app(), "Vic");
    const { roomId, fileId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "viewer", maxRedemptions: 1 });
    expect((await vic.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token })).body.role).toBe("viewer");
    expect((await vic.agent.get(`/api/v1/files/${fileId}/content`)).status).toBe(200);
    expect((await vic.agent.patch(`/api/v1/files/${fileId}`).send({ name: "x.js" })).status).toBe(403);
    expect((await vic.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" })).status).toBe(403);

    const s = await connect(ctx.url, vic.cookie);
    expect((await emit(s, "room:join", { roomId })).role).toBe("viewer");
    const sync = await emit(s, "file:sync", { roomId, fileId, generation: 1, stateVector: new Uint8Array([0]) });
    expect(sync.readOnly).toBe(true);
    const { update } = edit(new Y.Doc(), 0, "hack");
    const res = await emit(s, "file:update", { roomId, fileId, generation: 1, changeId: "c1", update });
    expect(res.ok).toBe(false);
    s.close();

    // Single-use link is spent; a revoked link is rejected.
    const eve = await signUp(app(), "Eve");
    expect((await eve.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token })).status).toBe(410);
    const inv2 = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await ada.agent.delete(`/api/v1/rooms/${roomId}/invites/${inv2.body.invite.id}`);
    expect((await eve.agent.post("/api/v1/invites/redeem").send({ token: inv2.body.token })).body.code).toBe("invite_revoked");
  });

  it("tells people before they join that a room records playback", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    const preview = await request(app()).post("/api/v1/invites/preview").send({ token: inv.body.token });
    expect(preview.body.room.recordPlayback).toBe(true);
    expect(preview.body.playbackRetentionDays).toBe(env.playbackRetentionDays);
    await ada.agent.patch(`/api/v1/rooms/${roomId}/settings`).send({ recordPlayback: false });
    const off = await request(app()).post("/api/v1/invites/preview").send({ token: inv.body.token });
    expect(off.body.room.recordPlayback).toBe(false);
    expect(off.body.playbackRetentionDays).toBeNull();
  });

  it("expires invites", async () => {
    const ada = await signUp(app(), "Ada");
    const bob = await signUp(app(), "Bob");
    const { roomId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await db.invite.update({ where: { id: inv.body.invite.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await bob.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token })).body.code).toBe("invite_expired");
  });

  it("removing a member cuts their live connection", async () => {
    const ada = await signUp(app(), "Ada");
    const bob = await signUp(app(), "Bob");
    const { roomId, fileId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await bob.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token });
    const s = await connect(ctx.url, bob.cookie);
    await emit(s, "room:join", { roomId });
    const removed = once(s, "room:removed");
    await ada.agent.delete(`/api/v1/rooms/${roomId}/members/${bob.user.id}`);
    await removed;
    const { update } = edit(new Y.Doc(), 0, "late");
    expect((await emit(s, "file:update", { roomId, fileId, generation: 1, changeId: "x", update })).ok).toBe(false);
    s.close();
  });
});

describe("collaboration durability", () => {
  it("relays updates, deduplicates retries and survives a restart", async () => {
    const ada = await signUp(app(), "Ada");
    const bob = await signUp(app(), "Bob");
    const { roomId, fileId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await bob.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token });

    const a = await connect(ctx.url, ada.cookie);
    const b = await connect(ctx.url, bob.cookie);
    await emit(a, "room:join", { roomId });
    await emit(b, "room:join", { roomId });
    const docA = new Y.Doc();
    const syncA = await emit(a, "file:sync", { roomId, fileId, generation: 1, stateVector: Y.encodeStateVector(docA) });
    Y.applyUpdate(docA, new Uint8Array(syncA.update));
    await emit(b, "file:sync", { roomId, fileId, generation: 1, stateVector: new Uint8Array([0]) });

    const original = docA.getText("content").toString();
    const { update } = edit(docA, 0, "// hi\n");
    const relayed = once(b, "file:update");
    const ack1 = await emit(a, "file:update", { roomId, fileId, generation: 1, changeId: "same-id", update });
    expect(ack1.ok).toBe(true);
    expect((await relayed).seq).toBe(ack1.seq);
    const ack2 = await emit(a, "file:update", { roomId, fileId, generation: 1, changeId: "same-id", update });
    expect(ack2).toMatchObject({ ok: true, duplicate: true, seq: ack1.seq });
    expect(await db.fileUpdate.count({ where: { fileId } })).toBe(1);

    // Simulate an API restart: drop memory, rebuild from checkpoint + journal.
    ctx.server.docs.resetMemory();
    const text = (await ada.agent.get(`/api/v1/files/${fileId}/content`)).body.text;
    expect(text).toBe(`// hi\n${original}`);
    a.close(); b.close();
  });

  it("compacts the journal and rebuilds identically", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId, fileId } = await roomWithFile(ada);
    // With playback recording off, compaction prunes everything the checkpoint covers.
    expect((await ada.agent.patch(`/api/v1/rooms/${roomId}/settings`).send({ recordPlayback: false })).status).toBe(200);
    let doc = new Y.Doc();
    Y.applyUpdate(doc, (await ctx.server.docs.sync(fileId, 1, new Uint8Array([0]))).update);
    for (let i = 0; i < 30; i++) {
      const e = edit(doc, 0, `${i};`);
      doc = e.doc;
      await ctx.server.docs.applyUpdate({ fileId, generation: 1, changeId: `c${i}`, update: e.update, authorId: ada.user.id });
    }
    const before = await ctx.server.docs.text(fileId);
    const result = await ctx.server.docs.compact(fileId);
    expect(result).toMatchObject({ verified: true, pruned: 30 });
    expect(await db.fileUpdate.count({ where: { fileId } })).toBe(0);
    ctx.server.docs.resetMemory();
    expect(await ctx.server.docs.text(fileId)).toBe(before);
    expect(roomId).toBeTruthy();
  });

  it("keeps the journal for playback when recording is on, until retention", async () => {
    const ada = await signUp(app(), "Ada");
    const { fileId } = await roomWithFile(ada);
    let doc = new Y.Doc();
    Y.applyUpdate(doc, (await ctx.server.docs.sync(fileId, 1, new Uint8Array([0]))).update);
    for (let i = 0; i < 12; i++) {
      const e = edit(doc, doc.getText("content").length, `${i};`);
      doc = e.doc;
      await ctx.server.docs.applyUpdate({ fileId, generation: 1, changeId: `p${i}`, update: e.update, authorId: ada.user.id });
    }
    expect(await ctx.server.docs.compact(fileId)).toMatchObject({ verified: true, pruned: 0 });
    const pb = (await ada.agent.get(`/api/v1/files/${fileId}/playback`)).body;
    expect(pb.recording).toBe(true);
    expect(pb.updates).toHaveLength(12);
    expect(pb.authors[ada.user.id]).toBe("Ada");
    // Replaying the starting checkpoint plus every step reproduces the file.
    const replay = new Y.Doc();
    Y.applyUpdate(replay, Buffer.from(pb.checkpoints[0].state, "base64"));
    const halfway = new Y.Doc();
    Y.applyUpdate(halfway, Buffer.from(pb.checkpoints[0].state, "base64"));
    pb.updates.forEach((u: { update: string }, i: number) => {
      Y.applyUpdate(replay, Buffer.from(u.update, "base64"));
      if (i < 6) Y.applyUpdate(halfway, Buffer.from(u.update, "base64"));
    });
    expect(replay.getText("content").toString()).toBe(await ctx.server.docs.text(fileId));
    expect(halfway.getText("content").toString()).toMatch(/0;1;2;3;4;5;$/);
    // Past the retention window, history is pruned back to a checkpoint.
    await db.checkpoint.updateMany({ where: { fileId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    await db.fileUpdate.updateMany({ where: { fileId }, data: { createdAt: new Date(Date.now() - 60_000) } });
    const pruned = await ctx.server.docs.pruneHistory(1000);
    expect(pruned.pruned).toBe(12);
    ctx.server.docs.resetMemory();
    expect(await ctx.server.docs.text(fileId)).toBe(replay.getText("content").toString());
  });

  it("restores a version into a new generation and rejects stale updates", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId, fileId } = await roomWithFile(ada);
    const v1 = await ada.agent.post(`/api/v1/files/${fileId}/versions`).send({ label: "v1" });
    const s = await connect(ctx.url, ada.cookie);
    await emit(s, "room:join", { roomId });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array((await emit(s, "file:sync", { roomId, fileId, generation: 1, stateVector: new Uint8Array([0]) })).update));
    const e = edit(doc, 0, "changed ");
    await emit(s, "file:update", { roomId, fileId, generation: 1, changeId: "a", update: e.update });

    const rebind = once(s, "file:rebind");
    const r = await ada.agent.post(`/api/v1/files/${fileId}/restore`).send({ checkpointId: v1.body.version.id });
    expect(r.body.generation).toBe(2);
    expect((await rebind).generation).toBe(2);
    const versions = (await ada.agent.get(`/api/v1/files/${fileId}/versions`)).body.versions;
    expect(versions.some((v: { kind: string }) => v.kind === "pre-restore")).toBe(true);

    // An old tab still on generation 1 cannot write.
    const stale = edit(e.doc, 0, "stale ");
    const res = await emit(s, "file:update", { roomId, fileId, generation: 1, changeId: "b", update: stale.update });
    expect(res.code).toBe("stale_generation");
    const sync = await emit(s, "file:sync", { roomId, fileId, generation: 1, stateVector: new Uint8Array([0]) });
    expect(sync.stale).toBe(true);
    expect((await ada.agent.get(`/api/v1/files/${fileId}/content`)).body.text).not.toContain("changed");
    s.close();
  });
});

describe("files", () => {
  it("enforces unique sibling names and rejects folder cycles", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId } = await roomWithFile(ada);
    const mk = (body: object) => ada.agent.post(`/api/v1/rooms/${roomId}/files`).send(body);
    expect((await mk({ name: "MAIN.js", kind: "file", parentId: null })).status).toBe(409);
    const a = (await mk({ name: "a", kind: "folder", parentId: null })).body.file;
    const b = (await mk({ name: "b", kind: "folder", parentId: a.id })).body.file;
    expect((await ada.agent.patch(`/api/v1/files/${a.id}`).send({ parentId: b.id })).status).toBe(400);
    const f = (await mk({ name: "x.js", kind: "file", parentId: b.id })).body.file;
    expect((await ada.agent.patch(`/api/v1/files/${f.id}`).send({ name: "y.js", parentId: null })).body.file).toMatchObject({ id: f.id, name: "y.js", parentId: null });
    const del = await ada.agent.delete(`/api/v1/files/${a.id}`);
    expect(del.body.deleted).toHaveLength(2);
    expect((await mk({ name: "a", kind: "folder", parentId: null })).status).toBe(201);
  });
});

describe("chat", () => {
  it("persists once per client id and paginates in stable order", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId } = await roomWithFile(ada);
    const s = await connect(ctx.url, ada.cookie);
    await emit(s, "room:join", { roomId });
    for (let i = 0; i < 5; i++) await emit(s, "chat:send", { roomId, text: `m${i}`, clientId: `c${i}` });
    const dup = await emit(s, "chat:send", { roomId, text: "m0", clientId: "c0" });
    expect(dup.ok).toBe(true);
    const page1 = (await ada.agent.get(`/api/v1/rooms/${roomId}/messages?limit=3`)).body;
    expect(page1.messages.map((m: { text: string }) => m.text)).toEqual(["m2", "m3", "m4"]);
    expect(page1.hasMore).toBe(true);
    const page2 = (await ada.agent.get(`/api/v1/rooms/${roomId}/messages?limit=3&before=${page1.messages[0].id}`)).body;
    expect(page2.messages.map((m: { text: string }) => m.text)).toEqual(["m0", "m1"]);
    s.close();
  });
});

describe("interviews", () => {
  it("keeps an authoritative clock through pause and resume", async () => {
    const ada = await signUp(app(), "Ada");
    const { roomId } = await roomWithFile(ada);
    const created = await ada.agent.post(`/api/v1/rooms/${roomId}/interviews`).send({ title: "T", prompt: "P", durationMinutes: 30, testCases: [] });
    const id = created.body.interview.id;
    const started = (await ada.agent.patch(`/api/v1/interviews/${id}`).send({ action: "start" })).body.interview;
    expect(started.status).toBe("running");
    const paused = (await ada.agent.patch(`/api/v1/interviews/${id}`).send({ action: "pause" })).body.interview;
    expect(paused.remainingMs).toBeGreaterThan(29 * 60_000);
    expect((await ada.agent.patch(`/api/v1/interviews/${id}`).send({ action: "pause" })).status).toBe(400);
    const resumed = (await ada.agent.patch(`/api/v1/interviews/${id}`).send({ action: "resume" })).body.interview;
    expect(new Date(resumed.deadline).getTime() - Date.now()).toBeGreaterThan(29 * 60_000);

    const bob = await signUp(app(), "Bob");
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await bob.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token });
    expect((await bob.agent.patch(`/api/v1/interviews/${id}`).send({ action: "end" })).status).toBe(403);
  });

  it("runs a candidate's tests in the interviewer's browser and marks them verified", async () => {
    const ada = await signUp(app(), "Ada");
    const bob = await signUp(app(), "Bob");
    const { roomId, fileId } = await roomWithFile(ada);
    const inv = await ada.agent.post(`/api/v1/rooms/${roomId}/invites`).send({ role: "editor" });
    await bob.agent.post("/api/v1/invites/redeem").send({ token: inv.body.token });
    const tests = [{ id: "t1", name: "one", input: "[1]", expected: "2" }, { id: "t2", name: "hid", input: "[2]", expected: "3", hidden: true }];
    const iv = (await ada.agent.post(`/api/v1/rooms/${roomId}/interviews`).send({ title: "T", prompt: "P", durationMinutes: 30, testCases: tests })).body.interview;
    await ada.agent.patch(`/api/v1/interviews/${iv.id}`).send({ action: "start", hostNotes: undefined });
    await ada.agent.patch(`/api/v1/interviews/${iv.id}`).send({ hostNotes: "private" });
    // Notes stay private.
    expect((await bob.agent.get(`/api/v1/interviews/${iv.id}/notes`)).status).toBe(403);
    expect((await ada.agent.get(`/api/v1/interviews/${iv.id}/notes`)).body.notes).toBe("private");

    const host = await connect(ctx.url, ada.cookie);
    const cand = await connect(ctx.url, bob.cookie);
    await emit(host, "room:join", { roomId });
    await emit(cand, "room:join", { roomId });
    const job = once(host, "run:execute");
    let candidateGotJob = false;
    cand.on("run:execute", () => { candidateGotJob = true; });
    const run = await bob.agent.post("/api/v1/runs").send({ roomId, fileId, withTests: true });
    expect(run.status).toBe(201);
    const payload = await job;
    expect(payload.tests.map((t: { id: string }) => t.id)).toEqual(["t1", "t2"]);
    // Only the executor may report.
    cand.emit("run:report", { runId: payload.runId, status: "succeeded", actuals: [{ id: "t1", actual: "2" }, { id: "t2", actual: "3" }] });
    host.emit("run:report", { runId: payload.runId, status: "succeeded", actuals: [{ id: "t1", actual: "2" }, { id: "t2", actual: "4" }] });
    await new Promise((r) => setTimeout(r, 300));
    const summary = (await ada.agent.get(`/api/v1/interviews/${iv.id}/summary`)).body.summary;
    expect(candidateGotJob).toBe(false);
    expect(summary.submissions[0]).toMatchObject({ verified: true, passed: 1, total: 2, by: "Bob" });
    expect((await bob.agent.get(`/api/v1/interviews/${iv.id}/report`)).status).toBe(403);
    expect((await ada.agent.get(`/api/v1/interviews/${iv.id}/report`)).body.report.notes).toBe("private");
    host.close(); cand.close();
  });
});

describe("client error reports", () => {
  it("accepts browser errors without keeping tokens from the URL", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await request(app()).post("/api/v1/client-errors").send({ message: "boom", url: "http://localhost:3100/reset?x=1#secret-token", kind: "boundary" });
    expect(r.status).toBe(204);
    const logged = spy.mock.calls.flat().join(" ");
    expect(logged).toContain("boom");
    expect(logged).toContain("/reset");
    expect(logged).not.toContain("secret-token");
    expect((await request(app()).post("/api/v1/client-errors").send({ kind: "nope" })).status).toBe(400);
    spy.mockRestore();
  });
});

describe("live demo", () => {
  it("creates isolated, temporary demo rooms for each scenario", async () => {
    const visitor = request.agent(app());
    const collab = await visitor.post("/api/v1/demo/start").send({ scenario: "collab" });
    expect(collab.status).toBe(201);
    expect(collab.body.user.isGuest).toBe(true);
    const room = (await visitor.get(`/api/v1/rooms/${collab.body.roomId}`)).body;
    expect(room.role).toBe("owner");
    expect(room.room.demo).toBe("collab");
    expect(room.members.some((m: { displayName: string }) => /demo/.test(m.displayName))).toBe(true);

    const viewer = await visitor.post("/api/v1/demo/start").send({ scenario: "viewer" });
    expect((await visitor.get(`/api/v1/rooms/${viewer.body.roomId}`)).body.role).toBe("viewer");

    // Another visitor cannot open someone else's demo room.
    const other = request.agent(app());
    await other.post("/api/v1/demo/start").send({ scenario: "collab" });
    expect((await other.get(`/api/v1/rooms/${collab.body.roomId}`)).status).toBe(404);

    // Reset swaps in a fresh room and deletes the old one.
    const reset = await visitor.post("/api/v1/demo/reset").send({ roomId: collab.body.roomId });
    expect(reset.status).toBe(201);
    expect(reset.body.roomId).not.toBe(collab.body.roomId);
    expect(await db.room.findUnique({ where: { id: collab.body.roomId } })).toBeNull();
  });

  it("starts the interview and the scripted interviewer when the candidate joins", async () => {
    const visitor = request.agent(app());
    const res = await visitor.post("/api/v1/demo/start").send({ scenario: "interview" });
    const cookie = (res.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!;
    const s = await connect(ctx.url, cookie);
    const started = once(s, "interview:state", 5000);
    const hello = once(s, "chat:message", 5000);
    const ack = await emit(s, "room:join", { roomId: res.body.roomId });
    expect(ack.role).toBe("editor");
    expect((await started).status).toBe("running");
    expect((await hello).authorName).toContain("interviewer");
    s.close();
    ctx.server.demo.stop();
  });

  it("cleans up expired demo rooms and guests", async () => {
    const visitor = request.agent(app());
    const { body } = await visitor.post("/api/v1/demo/start").send({ scenario: "collab" });
    await db.room.update({ where: { id: body.roomId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await db.user.updateMany({ where: { isGuest: true }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const r = await ctx.server.demo.cleanup();
    expect(r.rooms).toBeGreaterThanOrEqual(1);
    expect(await db.room.count()).toBe(0);
    expect(await db.user.count({ where: { isGuest: true } })).toBe(0);
    expect((await visitor.get("/api/v1/auth/me")).status).toBe(401);
  });
});

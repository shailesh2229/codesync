import { Router } from "express";
import {
  interviewCreateSchema, interviewUpdateSchema, nextInterviewStatus, remainingMs,
  type InterviewState, type InterviewStatus, type TestCase,
} from "@codesync/shared";
import type { Interview } from "@prisma/client";
import type { Db } from "../lib/db.js";
import { asyncHandler, badRequest, notFound, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import { requireAccess } from "../rooms/access.js";
import type { Realtime } from "../collab/realtime.js";

/** The server owns the clock: deadlines are absolute, pauses store remaining time. */
export class InterviewService {
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(private db: Db, private rt: () => Realtime | null) {}

  state(i: Interview, opts: { revealHidden: boolean }): InterviewState {
    const cases = (i.testCases as unknown as TestCase[]) ?? [];
    return {
      id: i.id, roomId: i.roomId, title: i.title, prompt: i.prompt, status: i.status as InterviewStatus,
      durationMs: i.durationMs, deadline: i.deadline?.toISOString() ?? null, remainingMs: i.remainingMs,
      serverNow: new Date().toISOString(), functionName: i.functionName, allowAi: i.allowAi, allowRun: i.allowRun,
      testCases: cases.map((t) => (t.hidden && !opts.revealHidden ? { id: t.id, name: t.name, input: "", expected: "", hidden: true } : t)),
      difficulty: (i.difficulty as InterviewState["difficulty"]) ?? null,
      questionId: i.questionId,
      language: i.language === "python" ? "python" : "javascript",
      hostId: i.createdById,
    };
  }

  private broadcast(i: Interview) {
    // Everyone receives the candidate view; the host refetches full test cases over HTTP.
    this.rt()?.emitRoom(i.roomId, "interview:state", this.state(i, { revealHidden: false }));
    void this.rt()?.everywhere("interview:changed", i.id);
  }

  /**
   * Any copy of the API with someone in the room keeps the clock too, because the
   * one that started it may stop. Whichever gets there first ends the interview.
   */
  start() {
    this.rt()?.onEverywhere("interview:changed", async (id: string) => {
      const i = await this.db.interview.findUnique({ where: { id } });
      if (i) this.schedule(i);
    });
    this.rt()?.onJoin((roomId) => void this.recover(roomId).catch(() => {}));
  }

  private schedule(i: Interview) {
    const existing = this.timers.get(i.id);
    if (existing) clearTimeout(existing);
    this.timers.delete(i.id);
    if (i.status !== "running" || !i.deadline) return;
    const delay = Math.max(0, i.deadline.getTime() - Date.now());
    const t = setTimeout(() => void this.expire(i.id), Math.min(delay, 2_147_000_000));
    t.unref?.();
    this.timers.set(i.id, t);
  }

  private async expire(id: string) {
    const i = await this.db.interview.findUnique({ where: { id } });
    if (!i || i.status !== "running") return;
    if (i.deadline && i.deadline.getTime() > Date.now() + 50) return this.schedule(i);
    const { count } = await this.db.interview.updateMany({ where: { id, status: "running", deadline: i.deadline }, data: { status: "ended", endedAt: new Date(), remainingMs: 0 } });
    if (count) this.broadcast(await this.db.interview.findUniqueOrThrow({ where: { id } }));
  }

  async recover(roomId?: string) {
    const running = await this.db.interview.findMany({ where: { status: "running", roomId } });
    for (const i of running) {
      if (i.deadline && i.deadline.getTime() <= Date.now()) await this.expire(i.id);
      else this.schedule(i);
    }
  }

  /** Starts a draft interview right away (used by the demo interviewer). */
  async startNow(id: string) {
    const now = Date.now();
    const current = await this.db.interview.findUnique({ where: { id } });
    if (!current || current.status !== "draft") return current;
    const i = await this.db.interview.update({
      where: { id }, data: { status: "running", startedAt: new Date(now), deadline: new Date(now + current.durationMs), remainingMs: null },
    });
    this.schedule(i);
    this.broadcast(i);
    return i;
  }

  stop() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  async summary(i: Interview) {
    const runs = await this.db.execution.findMany({ where: { interviewId: i.id }, orderBy: { createdAt: "asc" } });
    const names = new Map(
      (await this.db.user.findMany({ where: { id: { in: [...new Set(runs.map((r) => r.requesterId))] } }, select: { id: true, displayName: true } }))
        .map((u) => [u.id, u.displayName]),
    );
    const submissions = runs.map((r) => {
      const t = Array.isArray(r.tests) ? (r.tests as unknown as { passed: boolean }[]) : null;
      return {
        id: r.id, at: r.createdAt, withTests: r.withTests, status: r.status, revision: r.revision, verified: r.verified,
        passed: t ? t.filter((x) => x.passed).length : null, total: t ? t.length : null,
        by: names.get(r.requesterId) ?? "Former member", language: r.language, durationMs: r.durationMs,
      };
    });
    const scored = submissions.filter((s) => s.total !== null && s.total > 0) as (typeof submissions[number] & { passed: number; total: number })[];
    const best = scored.reduce<(typeof scored)[number] | null>((b, s) => (!b || s.passed / s.total > b.passed / b.total ? s : b), null);
    // Time used excludes pauses: duration minus what was left.
    // An ended interview stores what was left when it ended (0 if the clock ran out).
    const left = i.status === "ended"
      ? i.remainingMs ?? 0
      : remainingMs({ status: i.status as InterviewStatus, durationMs: i.durationMs, deadline: i.deadline, remainingMs: i.remainingMs }, Date.now());
    const usedMs = i.status === "draft" ? 0 : Math.max(0, i.durationMs - (left ?? 0));
    return {
      title: i.title, difficulty: i.difficulty, language: i.language, status: i.status,
      totalRuns: runs.length, testRuns: scored.length, best, last: scored.at(-1) ?? null,
      bestPercent: best ? Math.round((best.passed / best.total) * 100) : null,
      timeline: scored.map((s) => ({ id: s.id, at: s.at, passed: s.passed, total: s.total, revision: s.revision, verified: s.verified })),
      submissions, usedMs,
    };
  }

  router() {
    const r = Router();
    const db = this.db;

    r.get("/rooms/:id/interview", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const access = await requireAccess(db, req.params.id as string, me.id, "room:read");
      const i = await db.interview.findFirst({ where: { roomId: access.roomId }, orderBy: { createdAt: "desc" } });
      res.json({ interview: i ? this.state(i, { revealHidden: access.role === "owner" }) : null });
    }));

    r.post("/rooms/:id/interviews", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const access = await requireAccess(db, req.params.id as string, me.id, "interview:host");
      const input = parse(interviewCreateSchema, req.body);
      // One active interview per room.
      await db.interview.updateMany({ where: { roomId: access.roomId, status: { in: ["draft", "running", "paused"] } }, data: { status: "ended", endedAt: new Date() } });
      const i = await db.interview.create({
        data: {
          roomId: access.roomId, title: input.title, prompt: input.prompt, durationMs: input.durationMinutes * 60_000,
          functionName: input.functionName, testCases: input.testCases as never, allowAi: input.allowAi, allowRun: input.allowRun, createdById: me.id,
          difficulty: input.difficulty, questionId: input.questionId, language: input.language,
        },
      });
      this.broadcast(i);
      res.status(201).json({ interview: this.state(i, { revealHidden: true }) });
    }));

    r.patch("/interviews/:id", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const current = await db.interview.findUnique({ where: { id: req.params.id as string } });
      if (!current) throw notFound("Interview not found");
      await requireAccess(db, current.roomId, me.id, "interview:host");
      const input = parse(interviewUpdateSchema, req.body);
      // Private notes save on their own and are never broadcast.
      if (input.hostNotes !== undefined) {
        await db.interview.update({ where: { id: current.id }, data: { hostNotes: input.hostNotes } });
        if (Object.keys(input).length === 1) return res.json({ ok: true });
      }
      const data: Record<string, unknown> = {};
      if (input.action) {
        const next = nextInterviewStatus(current.status as InterviewStatus, input.action);
        if (!next) throw badRequest(`Cannot ${input.action} an interview that is ${current.status}`);
        const now = Date.now();
        const left = remainingMs({ status: current.status as InterviewStatus, durationMs: current.durationMs, deadline: current.deadline, remainingMs: current.remainingMs }, now);
        data.status = next;
        if (input.action === "start") Object.assign(data, { startedAt: new Date(now), deadline: new Date(now + current.durationMs), remainingMs: null });
        if (input.action === "pause") Object.assign(data, { remainingMs: left, deadline: null });
        if (input.action === "resume") Object.assign(data, { deadline: new Date(now + left), remainingMs: null });
        if (input.action === "end") Object.assign(data, { endedAt: new Date(now), remainingMs: left, deadline: null });
      }
      if (input.allowAi !== undefined) data.allowAi = input.allowAi;
      if (input.allowRun !== undefined) data.allowRun = input.allowRun;
      if (input.prompt !== undefined) data.prompt = input.prompt;
      if (input.testCases !== undefined) data.testCases = input.testCases;
      // Conditional update guards against two hosts racing on the same transition.
      const { count } = await db.interview.updateMany({ where: { id: current.id, status: current.status }, data });
      if (!count) throw badRequest("The interview changed. Refresh and try again.");
      const updated = await db.interview.findUniqueOrThrow({ where: { id: current.id } });
      this.schedule(updated);
      this.broadcast(updated);
      res.json({ interview: this.state(updated, { revealHidden: true }) });
    }));

    r.get("/interviews/:id/notes", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const i = await db.interview.findUnique({ where: { id: req.params.id as string }, select: { roomId: true, hostNotes: true } });
      if (!i) throw notFound("Interview not found");
      await requireAccess(db, i.roomId, me.id, "interview:host");
      res.json({ notes: i.hostNotes });
    }));

    r.get("/interviews/:id/summary", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const i = await db.interview.findUnique({ where: { id: req.params.id as string } });
      if (!i) throw notFound("Interview not found");
      await requireAccess(db, i.roomId, me.id, "interview:host");
      res.json({ summary: await this.summary(i) });
    }));

    /** The code of one submission, for the interviewer's review. */
    r.get("/interviews/:id/runs/:runId/source", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const run = await db.execution.findUnique({ where: { id: req.params.runId as string } });
      if (!run || run.interviewId !== req.params.id) throw notFound("Submission not found");
      await requireAccess(db, run.roomId, me.id, "interview:host");
      res.json({ source: run.source, fileName: run.fileName, revision: run.revision, language: run.language, createdAt: run.createdAt });
    }));

    /** Everything the printable report needs, for the interviewer only. */
    r.get("/interviews/:id/report", asyncHandler(async (req, res) => {
      const me = requireUser(req);
      const i = await db.interview.findUnique({ where: { id: req.params.id as string }, include: { room: { select: { name: true } } } });
      if (!i) throw notFound("Interview not found");
      await requireAccess(db, i.roomId, me.id, "interview:host");
      const summary = await this.summary(i);
      const lastWithCode = await db.execution.findFirst({ where: { interviewId: i.id }, orderBy: { createdAt: "desc" }, select: { source: true, fileName: true, revision: true } });
      const host = await db.user.findUnique({ where: { id: i.createdById }, select: { displayName: true } });
      res.json({
        report: {
          room: i.room.name,
          interview: this.state(i, { revealHidden: true }),
          interviewer: host?.displayName ?? "Interviewer",
          startedAt: i.startedAt, endedAt: i.endedAt, notes: i.hostNotes,
          summary, finalCode: lastWithCode,
          generatedAt: new Date().toISOString(),
        },
      });
    }));

    return r;
  }
}

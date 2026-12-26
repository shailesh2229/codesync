import { createHash } from "node:crypto";
import {
  canTransitionRun, languageFromName, limitOutput, runnableLanguage, RUN_LIMITS, TERMINAL_RUN_STATUSES,
  type RunnableLanguage, type RunResult, type RunStatus, type TestCase, type TestResult,
} from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { env } from "../env.js";
import { badRequest, forbidden, HttpError, notFound } from "../lib/http.js";
import { requireAccess } from "../rooms/access.js";
import type { DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";
import { compareTest, harnessSuffix } from "./harness.js";
import type { AuthUser } from "../auth/sessions.js";

interface Pending { timer: NodeJS.Timeout; socketId?: string; abort?: AbortController }

/**
 * Execution pipeline: check role and quota → freeze revision → queue → sandbox
 * → limit output → save → notify the room.
 *
 * Providers:
 *  - "piston": a managed, isolated execution service (PISTON_URL).
 *  - "browser-sandbox" (default for local development): a browser runs the frozen
 *    revision in a Web Worker inside an opaque-origin sandboxed iframe with a CSP that
 *    blocks network access. Submitted code never runs on the API host.
 *
 * Trust: a browser can report any result for code it runs. During an interview, a
 * candidate's test runs are therefore executed in the interviewer's browser when the
 * interviewer is connected, and marked verified. Self-reported results are labelled.
 */

/** Extra time a browser gets to load a language runtime (Pyodide) before the run limit applies. */
const RUNTIME_LOAD_MS: Record<RunnableLanguage, number> = { javascript: 0, python: 45_000 };
/** Longer than any run can take. */
export const ABANDONED_MS = RUN_LIMITS.wallClockMs + Math.max(...Object.values(RUNTIME_LOAD_MS)) + 15_000;

export class RunService {
  private pending = new Map<string, Pending>();
  private queue: (() => Promise<void>)[] = [];
  private active = 0;

  constructor(private db: Db, private docs: DocManager, private rt: () => Realtime | null) {}

  start() {
    this.rt()?.onEverywhere("run:stop", (runId: string) => {
      const p = this.pending.get(runId);
      p?.abort?.abort();
      if (p?.socketId) this.rt()?.io.to(p.socketId).emit("run:cancel", { runId });
    });
  }

  get provider() {
    return env.pistonUrl ? "piston" : "browser-sandbox";
  }

  async create(user: AuthUser, input: { roomId: string; fileId: string; withTests: boolean; socketId?: string }) {
    const access = await requireAccess(this.db, input.roomId, user.id, "run:create");
    const file = await this.db.file.findUnique({ where: { id: input.fileId } });
    if (!file || file.deletedAt || file.roomId !== access.roomId || file.kind !== "file") throw notFound("File not found");
    const language = runnableLanguage(file.name);
    if (!language) {
      throw badRequest(`Running ${languageFromName(file.name)} files is not supported. The runner executes single JavaScript (.js) and Python (.py) files.`);
    }
    const interview = await this.db.interview.findFirst({ where: { roomId: access.roomId, status: { in: ["running", "paused", "draft"] } }, orderBy: { createdAt: "desc" } });
    if (interview && !interview.allowRun && access.role !== "owner") throw forbidden("The host has turned off running code for this interview");
    if (interview?.status === "paused" && access.role !== "owner") throw forbidden("The interview is paused");

    const recent = await this.db.execution.count({ where: { requesterId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent >= RUN_LIMITS.perUserPerMinute) throw new HttpError(429, "You have reached the run limit. Wait a minute and try again.", "rate_limited");

    // Freeze the exact revision that will run.
    const source = await this.docs.text(file.id);
    if (Buffer.byteLength(source) > RUN_LIMITS.sourceBytes) throw badRequest("This file is too large to run");
    const revision = createHash("sha256").update(source).digest("hex").slice(0, 12);

    let tests: TestCase[] = [];
    if (input.withTests) {
      const latest = interview ?? (await this.db.interview.findFirst({ where: { roomId: access.roomId }, orderBy: { createdAt: "desc" } }));
      tests = (latest?.testCases as unknown as TestCase[]) ?? [];
      if (!tests.length) throw badRequest("There are no test cases for this room yet");
    }

    // Pick who executes: a server runner, the interviewer's browser (verified) or the requester's own.
    const target = this.provider === "piston" ? null : await this.pickExecutor(access.roomId, user, input.socketId, interview && input.withTests ? interview.createdById : null);
    const exec = await this.db.execution.create({
      data: {
        roomId: access.roomId, fileId: file.id, fileName: file.name, revision, source, language,
        requesterId: user.id, status: "queued", withTests: input.withTests, interviewId: interview?.id ?? null, provider: this.provider,
        executorId: target?.userId ?? null,
        verified: this.provider === "piston" || Boolean(target && interview && target.userId === interview.createdById),
      },
    });
    await this.publish(exec.id);

    const fnName = interview?.functionName ?? "solve";
    if (this.provider === "piston") this.enqueue(() => this.runPiston(exec.id, source, tests, fnName, language));
    else await this.dispatchToBrowser(exec.id, target?.socketId, source, tests, fnName, language);
    return this.view(exec.id, user.id);
  }

  private enqueue(job: () => Promise<void>) {
    this.queue.push(job);
    this.drain();
  }

  private drain() {
    while (this.active < 2 && this.queue.length) {
      const job = this.queue.shift()!;
      this.active++;
      job().finally(() => {
        this.active--;
        this.drain();
      });
    }
  }

  private async transition(id: string, to: RunStatus, data: Record<string, unknown> = {}) {
    const current = await this.db.execution.findUnique({ where: { id }, select: { status: true } });
    if (!current || !canTransitionRun(current.status as RunStatus, to)) return false;
    const { count } = await this.db.execution.updateMany({
      where: { id, status: current.status },
      data: { status: to, ...data, ...(TERMINAL_RUN_STATUSES.includes(to) ? { finishedAt: new Date() } : {}) },
    });
    if (count && TERMINAL_RUN_STATUSES.includes(to)) {
      const p = this.pending.get(id);
      if (p) clearTimeout(p.timer);
      this.pending.delete(id);
    }
    if (count) await this.publish(id);
    return count > 0;
  }

  /**
   * Interview test runs by a candidate go to the interviewer's browser when it is
   * connected to the room; everything else runs in the requester's own browser.
   */
  private async pickExecutor(roomId: string, user: AuthUser, socketId: string | undefined, hostId: string | null) {
    const rt = this.rt();
    if (!rt) return null;
    if (hostId && hostId !== user.id) {
      const sockets = await rt.sockets(`room:${roomId}`);
      const host = sockets.find((s) => (s.data as { user?: AuthUser }).user?.id === hostId);
      if (host) return { userId: hostId, socketId: host.id };
    }
    // The request and the socket may be on different copies of the API. Every socket is in a channel named after itself.
    const own = socketId ? (await rt.sockets(socketId)).find((s) => s.id === socketId) : undefined;
    if (own && (own.data as { user?: AuthUser }).user?.id === user.id) return { userId: user.id, socketId: own.id };
    return null;
  }

  private async dispatchToBrowser(id: string, socketId: string | undefined, source: string, tests: TestCase[], fnName: string, language: RunnableLanguage) {
    const rt = this.rt();
    if (!rt || !socketId) {
      await this.transition(id, "failed", { stderr: "No connected sandbox. Reload the room and try again." });
      return;
    }
    await this.transition(id, "running");
    const timer = setTimeout(() => {
      this.pending.delete(id);
      void this.transition(id, "timed_out", { stderr: `Stopped after ${RUN_LIMITS.wallClockMs / 1000}s without a result.`, durationMs: RUN_LIMITS.wallClockMs });
    }, RUN_LIMITS.wallClockMs + RUNTIME_LOAD_MS[language] + 5_000);
    this.pending.set(id, { timer, socketId });
    rt.io.to(socketId).emit("run:execute", {
      runId: id,
      language,
      source: language === "javascript" ? source + harnessSuffix(fnName) : source,
      functionName: fnName,
      tests: tests.map((t) => ({ id: t.id, input: t.input })),
      limits: { wallClockMs: RUN_LIMITS.wallClockMs, outputBytes: RUN_LIMITS.outputBytes, loadMs: RUNTIME_LOAD_MS[language] },
    });
  }

  /** Result reported by the browser sandbox that executed the run. */
  async report(userId: string, payload: { runId: string; status: string; stdout?: string; stderr?: string; durationMs?: number; actuals?: { id: string; actual?: string; error?: string }[] }) {
    const exec = await this.db.execution.findUnique({ where: { id: String(payload.runId) } });
    if (!exec || (exec.executorId ?? exec.requesterId) !== userId || exec.provider !== "browser-sandbox") return;
    const status: RunStatus = payload.status === "timed_out" ? "timed_out" : payload.status === "failed" ? "failed" : "succeeded";
    const stdout = limitOutput(String(payload.stdout ?? "")).text;
    const stderr = limitOutput(String(payload.stderr ?? "")).text;
    let tests: TestResult[] | null = null;
    if (exec.withTests) {
      const interview = exec.interviewId ? await this.db.interview.findUnique({ where: { id: exec.interviewId } }) : await this.db.interview.findFirst({ where: { roomId: exec.roomId }, orderBy: { createdAt: "desc" } });
      const cases = (interview?.testCases as unknown as TestCase[]) ?? [];
      const byId = new Map((payload.actuals ?? []).map((a) => [a.id, a]));
      tests = cases.map((tc) => {
        const a = byId.get(tc.id);
        return compareTest(tc, a?.actual?.slice(0, 10_000), a?.error?.slice(0, 2_000) ?? (a ? undefined : "Not run"));
      });
    }
    const durationMs = Math.max(0, Math.min(Math.round(Number(payload.durationMs) || 0), RUN_LIMITS.wallClockMs + 1000));
    await this.transition(exec.id, status, { stdout, stderr, durationMs, tests: tests as never });
  }

  private async runPiston(id: string, source: string, tests: TestCase[], fnName: string, language: RunnableLanguage) {
    if (!(await this.transition(id, "running"))) return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), RUN_LIMITS.wallClockMs + 3_000);
    this.pending.set(id, { timer, abort });
    const started = Date.now();
    const pyRunner = `
import json, runpy, sys, traceback
__tests = json.loads(${JSON.stringify(JSON.stringify(tests.map((t) => ({ id: t.id, input: t.input }))))})
try:
    g = runpy.run_path("main.py", run_name="__main__")
except BaseException:
    traceback.print_exc()
    g = {}
results = []
fn = g.get(${JSON.stringify(fnName)})
for t in __tests:
    try:
        if not callable(fn):
            raise NameError("Function ${fnName} is not defined")
        args = json.loads(t["input"])
        out = fn(*args) if isinstance(args, list) else fn(args)
        results.append({"id": t["id"], "actual": json.dumps(out, separators=(",", ":"))})
    except Exception as e:
        results.append({"id": t["id"], "error": f"{type(e).__name__}: {e}"})
if __tests:
    sys.stdout.write("\\n__CODESYNC_RESULTS__" + json.dumps(results))
`;
    const runner = `
const __tests = ${JSON.stringify(tests.map((t) => ({ id: t.id, input: t.input })))};
const __results = [];
await import("./main.mjs").catch((e) => { console.error(e && e.stack || String(e)); process.exitCode = 1; });
const fn = globalThis.__codesync_fn;
for (const t of __tests) {
  try {
    if (typeof fn !== "function") throw new Error("Function ${fnName} is not defined");
    const args = JSON.parse(t.input);
    const out = await fn(...(Array.isArray(args) ? args : [args]));
    __results.push({ id: t.id, actual: JSON.stringify(out === undefined ? null : out) });
  } catch (e) { __results.push({ id: t.id, error: String(e && e.message || e) }); }
}
if (__tests.length) process.stdout.write("\\n__CODESYNC_RESULTS__" + JSON.stringify(__results));
`;
    try {
      const resp = await fetch(`${env.pistonUrl!.replace(/\/$/, "")}/execute`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: abort.signal,
        body: JSON.stringify({
          language,
          version: "*",
          files: language === "python"
            ? [{ name: "runner.py", content: pyRunner }, { name: "main.py", content: source }]
            : [{ name: "runner.mjs", content: runner }, { name: "main.mjs", content: source + harnessSuffix(fnName) }],
          run_timeout: RUN_LIMITS.wallClockMs,
          run_memory_limit: 128 * 1024 * 1024,
        }),
      });
      if (!resp.ok) throw new Error(`Execution provider returned ${resp.status}`);
      const body = (await resp.json()) as { run?: { stdout?: string; stderr?: string; code?: number; signal?: string | null } };
      const run = body.run ?? {};
      let stdout = run.stdout ?? "";
      let actuals: { id: string; actual?: string; error?: string }[] = [];
      const marker = stdout.lastIndexOf("\n__CODESYNC_RESULTS__");
      if (marker !== -1) {
        try { actuals = JSON.parse(stdout.slice(marker + 22)); } catch { /* ignore */ }
        stdout = stdout.slice(0, marker);
      }
      const testResults = tests.length ? tests.map((tc) => {
        const a = actuals.find((x) => x.id === tc.id);
        return compareTest(tc, a?.actual, a?.error ?? (a ? undefined : "Not run"));
      }) : null;
      const status: RunStatus = run.signal === "SIGKILL" ? "timed_out" : run.code === 0 ? "succeeded" : "failed";
      await this.transition(id, status, {
        stdout: limitOutput(stdout).text, stderr: limitOutput(run.stderr ?? "").text,
        durationMs: Date.now() - started, tests: testResults as never,
      });
    } catch (e) {
      const aborted = abort.signal.aborted;
      await this.transition(id, aborted ? "timed_out" : "failed", { stderr: aborted ? "Execution timed out" : `Execution provider unavailable: ${(e as Error).message}`, durationMs: Date.now() - started });
    }
  }

  async cancel(user: AuthUser, runId: string) {
    const exec = await this.db.execution.findUnique({ where: { id: runId } });
    if (!exec) throw notFound("Run not found");
    const access = await requireAccess(this.db, exec.roomId, user.id, "room:read");
    if (exec.requesterId !== user.id && access.role !== "owner") throw forbidden("Only the person who started the run can cancel it");
    await this.rt()?.everywhere("run:stop", runId);
    await this.transition(runId, "cancelled", { stderr: "Cancelled" });
    return this.view(runId, user.id);
  }

  async get(user: AuthUser, runId: string) {
    const exec = await this.db.execution.findUnique({ where: { id: runId } });
    if (!exec) throw notFound("Run not found");
    await requireAccess(this.db, exec.roomId, user.id, "room:read");
    return this.view(runId, user.id);
  }

  async list(user: AuthUser, roomId: string) {
    const access = await requireAccess(this.db, roomId, user.id, "room:read");
    const rows = await this.db.execution.findMany({ where: { roomId: access.roomId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true } });
    return Promise.all(rows.map((r) => this.view(r.id, user.id)));
  }

  /** Hidden test details are only shown to the room owner (the interview host). */
  async view(id: string, viewerId: string | null): Promise<RunResult> {
    const exec = await this.db.execution.findUniqueOrThrow({ where: { id } });
    const requester = await this.db.user.findUnique({ where: { id: exec.requesterId }, select: { displayName: true } });
    const executor = exec.executorId && exec.executorId !== exec.requesterId
      ? await this.db.user.findUnique({ where: { id: exec.executorId }, select: { displayName: true } })
      : null;
    const isOwner = viewerId ? (await this.db.room.findUnique({ where: { id: exec.roomId }, select: { ownerId: true } }))?.ownerId === viewerId : false;
    const tests = (exec.tests as unknown as TestResult[] | null)?.map((t) =>
      t.hidden && !isOwner ? { ...t, actual: "", expected: "", error: t.error ? "Hidden test failed" : undefined } : t,
    ) ?? null;
    return {
      id: exec.id, roomId: exec.roomId, fileId: exec.fileId, fileName: exec.fileName, revision: exec.revision,
      status: exec.status as RunStatus, stdout: exec.stdout, stderr: exec.stderr, durationMs: exec.durationMs, tests,
      requesterId: exec.requesterId, requesterName: requester?.displayName ?? "Someone", createdAt: exec.createdAt.toISOString(), provider: exec.provider,
      language: exec.language, verified: exec.verified, executedByName: executor?.displayName ?? null,
    };
  }

  private async publish(id: string) {
    const rt = this.rt();
    if (!rt) return;
    const view = await this.view(id, null);
    rt.emitRoom(view.roomId, "run:result", view);
  }

  /** Marks runs left over from a process that is gone as failed. A younger one may still be running through another copy. */
  async recover() {
    await this.db.execution.updateMany({
      where: { status: { in: ["queued", "running"] }, createdAt: { lt: new Date(Date.now() - ABANDONED_MS) } },
      data: { status: "failed", stderr: "The server restarted before this run finished. Run it again.", finishedAt: new Date() },
    });
  }
}

import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { demoStartSchema, findQuestion, starterCode, type DemoScenario } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { env } from "../env.js";
import { asyncHandler, badRequest, notFound, parse } from "../lib/http.js";
import { createSession, publicUser, setSessionCookie } from "../auth/sessions.js";
import { createGuest, guestName } from "../auth/guests.js";
import { seedRoom } from "../rooms/routes.js";
import { TEMPLATES } from "../rooms/templates.js";
import type { DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";
import type { InterviewService } from "../interviews/service.js";
import { log, reportError } from "../lib/log.js";
import { DemoBot } from "./bot.js";

const BOT_NAMES: Record<DemoScenario, string> = {
  collab: "Maya (demo teammate)",
  interview: "Jordan (interviewer)",
  viewer: "Sam (presenting)",
};

const ROOM_NAMES: Record<DemoScenario, string> = {
  collab: "Demo: collaborative coding",
  interview: "Demo: technical interview",
  viewer: "Demo: watch a live session",
};

const VIEWER_SEED = `// Live session: building a tiny rate limiter.
// You're watching as a viewer: you can read, follow along and chat.

`;

/** A bot's membership starts here. The copy of the API that moves it on runs the script. */
const NOT_YET = new Date(0);

/** Creates and runs the temporary rooms behind "Try live demo". */
export class DemoService {
  private bots = new Map<string, DemoBot>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(
    private db: Db,
    private docs: DocManager,
    private rt: () => Realtime | null,
    private interviews: InterviewService,
  ) {}

  private get ttlMs() {
    return env.demoHours * 3600 * 1000;
  }

  async createRoom(scenario: DemoScenario, userId: string) {
    const expiresAt = new Date(Date.now() + this.ttlMs);
    const bot = await createGuest(this.db, BOT_NAMES[scenario], this.ttlMs, { bot: true });
    const botOwns = scenario !== "collab";
    const room = await this.db.room.create({
      data: {
        name: ROOM_NAMES[scenario],
        visibility: "private",
        ownerId: botOwns ? bot.id : userId,
        demo: scenario,
        expiresAt,
        recordPlayback: true,
        memberships: {
          create: botOwns
            ? [{ userId: bot.id, role: "owner", lastOpenedAt: NOT_YET }, { userId, role: scenario === "viewer" ? "viewer" : "editor" }]
            : [{ userId, role: "owner" }, { userId: bot.id, role: "editor", lastOpenedAt: NOT_YET }],
        },
      },
    });

    if (scenario === "collab") {
      await seedRoom(this.db, this.docs, room.id, TEMPLATES.javascript ?? []);
    } else if (scenario === "viewer") {
      await seedRoom(this.db, this.docs, room.id, [
        { path: "src/main.js", content: VIEWER_SEED },
        { path: "README.md", content: "# Live session\n\nSam is building a token-bucket rate limiter. Watch the code appear, and ask questions in chat.\n" },
      ]);
    } else {
      const q = findQuestion("two-sum")!;
      await seedRoom(this.db, this.docs, room.id, [
        { path: "solution.js", content: starterCode(q, "javascript") },
        { path: "NOTES.md", content: "# Scratchpad\n\nWrite down your approach here, or talk it through in chat.\n" },
      ]);
      await this.db.interview.create({
        data: {
          roomId: room.id, title: q.title, prompt: q.prompt, durationMs: 20 * 60_000, functionName: q.functionName,
          testCases: q.testCases as never, allowAi: false, allowRun: true, createdById: bot.id,
          difficulty: q.difficulty, questionId: q.id, language: "javascript",
        },
      });
    }
    return { room, bot };
  }

  /** Starts the scripted participant once a person opens the demo room. */
  async onJoin(roomId: string, userId: string) {
    if (this.bots.has(roomId)) return;
    const room = await this.db.room.findUnique({ where: { id: roomId }, select: { demo: true, expiresAt: true } });
    if (!room?.demo) return;
    const botMember = await this.db.membership.findFirst({
      where: { roomId, user: { isBot: true } }, include: { user: { select: { id: true, displayName: true } } },
    });
    if (!botMember || botMember.userId === userId || this.bots.has(roomId)) return;
    if (this.rt()?.hasVirtual(roomId, botMember.userId)) return; // already here, run by another copy of the API
    const bot = new DemoBot(this.db, this.docs, this.rt, roomId, botMember.user);
    this.bots.set(roomId, bot);
    // The script plays once, even when two copies see someone join at the same moment. After that a join only shows the bot again.
    const { count } = await this.db.membership.updateMany({ where: { id: botMember.id, lastOpenedAt: NOT_YET }, data: { lastOpenedAt: new Date() } });
    this.script(room.demo as DemoScenario, bot, count === 0).catch((e) => {
      reportError("api", "demo bot script failed", { roomId, error: (e as Error).message });
    });
  }

  private async script(scenario: DemoScenario, bot: DemoBot, alreadyRan: boolean) {
    const main = scenario === "interview" ? "solution.js" : "src/main.js";
    if (alreadyRan) return bot.look(main);
    await bot.wait(1200);
    await bot.look(main);

    if (scenario === "collab") {
      await bot.wait(1500);
      await bot.say("Hi! I'm Maya, a scripted teammate for this demo. I'll add a helper at the bottom of src/main.js. Try typing in the same file while I do.");
      await bot.wait(2500);
      await bot.type(main, `
// Added by Maya: group the team by name length.
function byLength(names) {
  const groups = {};
  for (const name of names) {
    (groups[name.length] ??= []).push(name);
  }
  return groups;
}

console.log("By length:", byLength(team));
`);
      await bot.wait(800);
      await bot.say("Done. Press Run (Ctrl/⌘ + Enter) and everyone in the room sees the same output. Save a version in History to try restoring it, or use Share to invite someone real.");
    }

    if (scenario === "interview") {
      const interview = await this.db.interview.findFirst({ where: { roomId: bot.roomId }, orderBy: { createdAt: "desc" } });
      if (interview) await this.interviews.startNow(interview.id);
      await bot.wait(1000);
      await bot.say("Hi, I'm Jordan, your (scripted) interviewer. The problem is in the Interview tab and the 20-minute clock is running on the server.");
      await bot.wait(2500);
      await bot.say("Write your solution in solution.js, then press Run tests (Ctrl/⌘ + Shift + Enter). Two of the tests are hidden, like in a real interview. AI help is turned off while the interview runs.");
      await bot.wait(6000);
      await bot.type("NOTES.md", "\n- Interviewer hint: a hash map from value to index lets you do this in one pass.\n", { cps: 40 });
    }

    if (scenario === "viewer") {
      await bot.wait(1200);
      await bot.say("Welcome! I'm Sam. I'll write a small token-bucket rate limiter. You're a viewer, so the editor is read-only for you, but chat works.");
      await bot.wait(1500);
      await bot.type(main, `class TokenBucket {
  constructor(capacity, refillPerSecond) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillPerSecond = refillPerSecond;
    this.updatedAt = Date.now();
  }
`);
      await bot.say("First the state: how many tokens fit, and how fast they come back.");
      await bot.wait(1200);
      await bot.type(main, `
  refill(now = Date.now()) {
    const elapsed = (now - this.updatedAt) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
    this.updatedAt = now;
  }

  take(now = Date.now()) {
    this.refill(now);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
`);
      await bot.say("Refill lazily on each request, so no timers are needed.");
      await bot.wait(1200);
      await bot.type(main, `
const bucket = new TokenBucket(3, 1);
const start = Date.now();
const results = [0, 100, 200, 300, 1500].map((ms) => bucket.take(start + ms));
console.log(results); // [true, true, true, false, true]
`);
      await bot.say("That's it. The last request succeeds because a token came back after a second. Create your own room to try editing.");
    }
  }

  /** Deletes expired demo/guest rooms and guest accounts. */
  async cleanup() {
    const now = new Date();
    const rooms = await this.db.room.findMany({
      where: { OR: [{ expiresAt: { lt: now } }, { owner: { isGuest: true, expiresAt: { lt: now } } }] },
      select: { id: true, files: { select: { id: true } } },
    });
    for (const room of rooms) {
      await this.rt()?.everywhere("demo:stop", room.id);
      this.rt()?.emitRoom(room.id, "room:deleted", { roomId: room.id });
      this.rt()?.forgetFiles(room.files.map((f) => f.id));
    }
    if (rooms.length) await this.db.room.deleteMany({ where: { id: { in: rooms.map((r) => r.id) } } });
    const users = await this.db.user.deleteMany({ where: { isGuest: true, expiresAt: { lt: now } } });
    if (rooms.length || users.count) log("info", "demo cleanup", { rooms: rooms.length, users: users.count });
    return { rooms: rooms.length, users: users.count };
  }

  start() {
    this.rt()?.onEverywhere("demo:stop", (roomId: string) => {
      this.bots.get(roomId)?.stop();
      this.bots.delete(roomId);
    });
    const run = () => void this.cleanup().catch((e) => reportError("api", "demo cleanup failed", { error: (e as Error).message }));
    run();
    this.cleanupTimer = setInterval(run, 10 * 60 * 1000);
    this.cleanupTimer.unref?.();
    this.rt()?.onJoin((roomId, userId) => void this.onJoin(roomId, userId).catch(() => {}));
  }

  stop() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    for (const bot of this.bots.values()) bot.stop();
    this.bots.clear();
  }

  router() {
    const r = Router();
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: env.isTest ? 1000 : env.isProd ? 20 : 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Too many demos started from this network. Try again in a few minutes.", code: "rate_limited" },
    });

    const signIn = async (res: Response, userId: string) => {
      const { token } = await createSession(this.db, userId, this.ttlMs);
      setSessionCookie(res, token, this.ttlMs);
    };

    r.post("/demo/start", limiter, asyncHandler(async (req, res) => {
      const input = parse(demoStartSchema, req.body ?? {});
      let user = req.user ? publicUser(req.user) : null;
      if (!user) {
        const guest = await createGuest(this.db, input.displayName ?? guestName(), this.ttlMs);
        await signIn(res, guest.id);
        user = publicUser(guest);
      }
      const { room } = await this.createRoom(input.scenario, user.id);
      res.status(201).json({ roomId: room.id, scenario: input.scenario, expiresAt: room.expiresAt, user });
    }));

    /** Replaces a demo room with a fresh copy of the same scenario. */
    r.post("/demo/reset", limiter, asyncHandler(async (req, res) => {
      if (!req.user) throw badRequest("Start a demo first");
      const { roomId } = parse(z.object({ roomId: z.string().min(1).max(64) }), req.body ?? {});
      const room = await this.db.room.findUnique({
        where: { id: roomId }, include: { memberships: { where: { userId: req.user.id } } },
      });
      if (!room?.demo || !room.memberships.length) throw notFound("Demo room not found");
      const fresh = await this.createRoom(room.demo as DemoScenario, req.user.id);
      await this.rt()?.everywhere("demo:stop", roomId);
      const files = await this.db.file.findMany({ where: { roomId }, select: { id: true } });
      const oldBots = await this.db.membership.findMany({ where: { roomId, user: { isBot: true } }, select: { userId: true } });
      this.rt()?.emitRoom(roomId, "room:deleted", { roomId });
      await this.db.room.delete({ where: { id: roomId } });
      await this.db.user.deleteMany({ where: { id: { in: oldBots.map((b) => b.userId) }, isBot: true } });
      this.rt()?.forgetFiles(files.map((f) => f.id));
      res.status(201).json({ roomId: fresh.room.id, scenario: room.demo, expiresAt: fresh.room.expiresAt });
    }));

    return r;
  }
}

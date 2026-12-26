import express from "express";
import { createServer } from "node:http";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import type { Pool } from "pg";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/postgres-adapter";
import { env } from "./env.js";
import type { Db } from "./lib/db.js";
import { errorHandler, HttpError } from "./lib/http.js";
import { log, requestLog } from "./lib/log.js";
import { sessionMiddleware } from "./auth/sessions.js";
import { authRouter } from "./auth/routes.js";
import { devOutbox, mailProvider } from "./lib/mailer.js";
import { roomsRouter } from "./rooms/routes.js";
import { filesRouter } from "./files/routes.js";
import { DocManager } from "./collab/docs.js";
import { Realtime } from "./collab/realtime.js";
import { ABANDONED_MS, RunService } from "./runs/service.js";
import { runsRouter } from "./runs/routes.js";
import { InterviewService } from "./interviews/service.js";
import { aiRouter } from "./ai/routes.js";
import { githubRouter } from "./github/routes.js";
import { DemoService } from "./demo/service.js";
import { telemetryRouter } from "./telemetry/routes.js";

/** `cluster`: a connection pool for passing live updates between several copies of this API. */
export function createApp(db: Db, opts: { cluster?: Pool } = {}) {
  const app = express();
  const http = createServer(app);
  const docs = new DocManager(db);
  let realtime: Realtime | null = null;
  const rt = () => realtime;
  const runs = new RunService(db, docs, rt);
  const interviews = new InterviewService(db, rt);
  const demo = new DemoService(db, docs, rt, interviews);
  let retention: NodeJS.Timeout | null = null;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: env.webOrigins, credentials: true }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(requestLog);

  // CSRF defence in depth: state-changing requests must come from a trusted origin.
  app.use((req, _res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin && !env.webOrigins.includes(origin)) return next(new HttpError(403, "Untrusted origin", "bad_origin"));
    next();
  });

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/v1/health", async (_req, res) => {
    let database = "ok";
    try { await db.$queryRaw`SELECT 1`; } catch { database = "down"; }
    res.json({
      ok: database === "ok", database, runner: runs.provider, ai: env.aiEnabled, mail: mailProvider(),
      github: Boolean(env.githubClientId && env.githubClientSecret), time: new Date().toISOString(),
    });
  });

  const api = express.Router();
  api.use(sessionMiddleware(db));
  api.use("/auth", authRouter(db, rt));
  api.use(roomsRouter(db, docs, rt));
  api.use(filesRouter(db, docs, rt));
  api.use(runsRouter(runs));
  api.use(interviews.router());
  api.use(aiRouter(db));
  api.use(githubRouter(db, docs, rt));
  api.use(demo.router());
  api.use(telemetryRouter());
  if (!env.isProd) api.get("/dev/outbox", (_req, res) => res.json({ messages: devOutbox }));
  api.use((_req, _res, next) => next(new HttpError(404, "Not found", "not_found")));
  app.use("/api/v1", api);
  app.use(errorHandler);

  const io = new Server(http, {
    cors: { origin: env.webOrigins, credentials: true },
    maxHttpBufferSize: 1e6,
    connectionStateRecovery: { maxDisconnectionDuration: 0 },
    ...(opts.cluster ? { adapter: createAdapter(opts.cluster, { errorHandler: (e: Error) => log("warn", "live updates between copies", { error: e.message }) }) } : {}),
  });
  realtime = new Realtime(io, db, docs, Boolean(opts.cluster));
  realtime.use((socket) => {
    socket.on("run:report", (payload) => void runs.report(socket.data.user.id, payload).catch(() => {}));
  });
  realtime.attach();

  return {
    app, http, io, docs, runs, interviews, realtime, demo,
    async start(port = env.port) {
      docs.start();
      runs.start();
      interviews.start();
      await runs.recover();
      await interviews.recover();
      demo.start();
      // Prune playback history past the retention window, hourly.
      const prune = () => {
        void docs.pruneHistory(env.playbackRetentionDays * 86_400_000).catch(() => {});
        void runs.recover().catch(() => {});
      };
      setTimeout(() => void runs.recover().catch(() => {}), ABANDONED_MS).unref(); // runs a restart cut short
      prune();
      retention = setInterval(prune, 3_600_000);
      retention.unref?.();
      await new Promise<void>((resolve) => http.listen(port, resolve));
      return http.address();
    },
    async stop() {
      docs.stop();
      interviews.stop();
      demo.stop();
      if (retention) clearInterval(retention);
      io.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}

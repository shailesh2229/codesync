import pg from "pg";
import { env } from "./env.js";
import { prisma } from "./lib/db.js";
import { createApp } from "./app.js";

// With several copies of the API, Postgres carries live updates between them.
const cluster = env.cluster ? new pg.Pool({ connectionString: env.databaseUrl, max: 4 }) : undefined;
cluster?.on("error", (e) => console.warn("[api] idle database connection closed:", e.message));
const server = createApp(prisma, { cluster });
await server.start(env.port);
console.log(`[api] CodeSync API listening on http://localhost:${env.port} (runner: ${server.runs.provider}, ai: ${env.aiEnabled ? env.aiModel : "off"})`);

const shutdown = async () => {
  await server.stop().catch(() => {});
  await cluster?.end().catch(() => {});
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

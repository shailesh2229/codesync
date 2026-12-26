import { env } from "./env.js";
import { prisma } from "./lib/db.js";
import { createApp } from "./app.js";

const server = createApp(prisma);
await server.start(env.port);
console.log(`[api] CodeSync API listening on http://localhost:${env.port} (runner: ${server.runs.provider}, ai: ${env.aiEnabled ? env.aiModel : "off"})`);

const shutdown = async () => {
  await server.stop().catch(() => {});
  await prisma.$disconnect();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

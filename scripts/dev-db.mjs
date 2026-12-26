// Local PostgreSQL for development without Docker or a system install.
// Uses the `embedded-postgres` binaries from npm and keeps data in .data/pg.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { join } from "node:path";

const port = Number(process.env.PGPORT ?? 5433);
const dataDir = join(process.cwd(), ".data", "pg");
const fresh = !existsSync(join(dataDir, "PG_VERSION"));

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "codesync",
  password: "codesync",
  port,
  persistent: true,
  onLog: () => {},
});

if (fresh) await pg.initialise();
await pg.start();
for (const name of ["codesync", "codesync_test"]) {
  try { await pg.createDatabase(name); } catch { /* already exists */ }
}
console.log(`PostgreSQL ready on postgresql://codesync:codesync@localhost:${port}/codesync`);

const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);

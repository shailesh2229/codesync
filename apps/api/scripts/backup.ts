/**
 * Portable logical backup and restore for CodeSync (no pg_dump needed).
 *
 *   npm run backup -w @codesync/api                      -> backups/codesync-<time>.ndjson.gz
 *   npm run backup -w @codesync/api -- --out file.gz
 *   npm run restore -w @codesync/api -- file.gz --force  (replaces every table)
 *
 * Uses DATABASE_URL. The file holds one JSON line per row; bytes, dates and JSON
 * keep their types. Restore inserts tables in foreign-key order inside one
 * transaction, so a failed restore leaves the database unchanged.
 * Where pg_dump is available, `pg_dump -Fc` is an equally good choice.
 */
import { createReadStream, createWriteStream, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip, createGzip } from "node:zlib";
import { PrismaClient, type Prisma } from "@prisma/client";

type Column = { name: string; udt: string };
type Table = { name: string; columns: Column[]; key: string[]; selfRef?: { column: string; target: string } };
type Encoded = null | string | number | boolean | { $b: string } | { $d: string } | { $j: unknown } | { $n: string };

const FORMAT = 1;
const BATCH = 500;
const db = new PrismaClient();
const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

async function tables(): Promise<Table[]> {
  const cols = await db.$queryRaw<{ table_name: string; column_name: string; udt_name: string }[]>`
    SELECT c.table_name, c.column_name, c.udt_name FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' ORDER BY c.table_name, c.ordinal_position`;
  const keys = await db.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT tc.table_name, kcu.column_name FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
    WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY' ORDER BY kcu.ordinal_position`;
  const fks = await db.$queryRaw<{ table_name: string; column_name: string; foreign_table: string; foreign_column: string }[]>`
    SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table, ccu.column_name AS foreign_column
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'`;

  const byName = new Map<string, Table>();
  for (const c of cols) {
    const t = byName.get(c.table_name) ?? { name: c.table_name, columns: [], key: [] };
    t.columns.push({ name: c.column_name, udt: c.udt_name });
    byName.set(c.table_name, t);
  }
  for (const k of keys) byName.get(k.table_name)?.key.push(k.column_name);

  // Order tables so that every referenced table comes first.
  const deps = new Map<string, Set<string>>([...byName.keys()].map((n) => [n, new Set<string>()]));
  for (const fk of fks) {
    if (fk.table_name === fk.foreign_table) byName.get(fk.table_name)!.selfRef = { column: fk.column_name, target: fk.foreign_column };
    else deps.get(fk.table_name)?.add(fk.foreign_table);
  }
  const ordered: Table[] = [];
  const done = new Set<string>();
  while (ordered.length < byName.size) {
    const ready = [...byName.keys()].filter((n) => !done.has(n) && [...deps.get(n)!].every((d) => done.has(d) || !byName.has(d)));
    if (!ready.length) throw new Error("Circular foreign keys between tables; use pg_dump instead");
    for (const n of ready.sort()) { done.add(n); ordered.push(byName.get(n)!); }
  }
  return ordered;
}

function encode(v: unknown, udt: string): Encoded {
  if (v === null || v === undefined) return null;
  if (v instanceof Uint8Array) return { $b: Buffer.from(v).toString("base64") };
  if (v instanceof Date) return { $d: v.toISOString() };
  if (typeof v === "bigint") return { $n: v.toString() };
  if (udt === "json" || udt === "jsonb") return { $j: v };
  if (typeof v === "object") return { $j: v }; // e.g. Decimal; restored through a cast
  return v as string | number | boolean;
}

function decode(v: Encoded, udt: string): unknown {
  if (v === null || typeof v !== "object") return v;
  if ("$b" in v) return Buffer.from(v.$b, "base64");
  // Prisma stores DateTime as timestamp without time zone, in UTC. Passing a Date would be
  // converted through the session's TimeZone setting, so naive columns get the UTC wall time.
  if ("$d" in v) return udt === "timestamptz" ? new Date(v.$d) : v.$d.replace(/Z$/, "");
  if ("$n" in v) return v.$n;
  return udt === "json" || udt === "jsonb" ? JSON.stringify(v.$j) : String(v.$j);
}

async function backup(out: string) {
  mkdirSync(dirname(out), { recursive: true });
  const gz = createGzip();
  const done = new Promise<void>((ok, fail) => gz.pipe(createWriteStream(out)).on("finish", ok).on("error", fail));
  const write = (line: unknown) => new Promise<void>((ok) => (gz.write(JSON.stringify(line) + "\n") ? ok() : gz.once("drain", ok)));

  const list = await tables();
  await write({ format: FORMAT, createdAt: new Date().toISOString(), tables: list.map((t) => t.name), columns: Object.fromEntries(list.map((t) => [t.name, t.columns.map((c) => c.name)])) });
  const counts: Record<string, number> = {};
  for (const t of list) {
    const order = (t.key.length ? t.key : t.columns.slice(0, 1).map((c) => c.name)).map(q).join(", ");
    let n = 0;
    for (let offset = 0; ; offset += BATCH) {
      const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT * FROM ${q(t.name)} ORDER BY ${order} LIMIT ${BATCH} OFFSET ${offset}`);
      for (const row of rows) await write({ t: t.name, r: t.columns.map((c) => encode(row[c.name], c.udt)) });
      n += rows.length;
      if (rows.length < BATCH) break;
    }
    counts[t.name] = n;
  }
  gz.end();
  await done;
  console.log(`Backed up ${Object.values(counts).reduce((a, b) => a + b, 0)} rows from ${list.length} tables to ${out}`);
  console.table(counts);
}

async function restore(file: string, force: boolean) {
  const list = await tables();
  const rows = new Map<string, Encoded[][]>(list.map((t) => [t.name, []]));
  let header: { format: number; tables: string[]; columns: Record<string, string[]> } | null = null;
  for await (const line of createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue;
    const item = JSON.parse(line);
    if (!header) { header = item; continue; }
    if (!rows.has(item.t)) throw new Error(`The backup has a table "${item.t}" that this database does not; run prisma db push first`);
    rows.get(item.t)!.push(item.r);
  }
  if (header?.format !== FORMAT || !header.columns) throw new Error("Not a CodeSync backup file (or a newer format)");
  const saved = header;

  const existing = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM ${q("User")}`).catch(() => [{ n: 0n }]);
  if (Number(existing[0]!.n) > 0 && !force) throw new Error("The database already has data. Pass --force to replace every table.");

  await db.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRawUnsafe(`TRUNCATE ${list.map((t) => q(t.name)).join(", ")} CASCADE`);
    for (const t of list) {
      let pending = rows.get(t.name)!;
      // Rows that point at rows of the same table (file trees) go in parent-first order.
      if (t.selfRef) pending = parentFirst(t, pending, saved.columns[t.name] ?? []);
      if (!pending.length) continue;
      // Match columns by name: column order differs between databases.
      const names = saved.columns[t.name] ?? [];
      const cols = names.map((name) => {
        const c = t.columns.find((x) => x.name === name);
        if (!c) throw new Error(`Column ${t.name}.${name} is in the backup but not in this database`);
        return c;
      });
      for (let i = 0; i < pending.length; i += BATCH) {
        const chunk = pending.slice(i, i + BATCH);
        const params: unknown[] = [];
        const values = chunk.map((r) => `(${cols.map((c, j) => { params.push(decode(r[j] ?? null, c.udt)); return `$${params.length}::${q(c.udt)}`; }).join(", ")})`);
        await tx.$executeRawUnsafe(`INSERT INTO ${q(t.name)} (${cols.map((c) => q(c.name)).join(", ")}) VALUES ${values.join(", ")}`, ...params);
      }
    }
  }, { timeout: 10 * 60_000, maxWait: 30_000 });

  const total = [...rows.values()].reduce((a, r) => a + r.length, 0);
  console.log(`Restored ${total} rows into ${list.length} tables from ${file}`);
}

function parentFirst(t: Table, rows: Encoded[][], names: string[]) {
  const col = names.indexOf(t.selfRef!.column);
  const target = names.indexOf(t.selfRef!.target);
  const placed = new Set<unknown>();
  const out: Encoded[][] = [];
  let rest = rows;
  while (rest.length) {
    const next = rest.filter((r) => r[col] === null || placed.has(r[col]));
    if (!next.length) throw new Error(`Rows in ${t.name} reference missing parents`);
    for (const r of next) { placed.add(r[target]); out.push(r); }
    rest = rest.filter((r) => !next.includes(r));
  }
  return out;
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
try {
  if (cmd === "backup") {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await backup(resolve(flag("--out") ?? `../../backups/codesync-${stamp}.ndjson.gz`));
  } else if (cmd === "restore") {
    const file = args.find((a) => !a.startsWith("--"));
    if (!file) throw new Error("Usage: restore <file.ndjson.gz> [--force]");
    await restore(resolve(file), args.includes("--force"));
  } else {
    throw new Error("Usage: backup [--out file] | restore <file> [--force]");
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

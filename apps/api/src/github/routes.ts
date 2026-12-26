import { Router } from "express";
import { githubImportSchema, githubTreeSchema, validateFileName } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { env } from "../env.js";
import { asyncHandler, badRequest, conflict, HttpError, parse } from "../lib/http.js";
import { requireUser } from "../auth/sessions.js";
import { requireAccess } from "../rooms/access.js";
import { createNode, ensureFolders, siblingKey } from "../files/service.js";
import type { DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";
import { listFiles } from "../files/service.js";

const MAX_FILE_BYTES = 100 * 1024;
const MAX_TOTAL_BYTES = 1024 * 1024;
const MAX_FILES = 25;

const SECRET = [/(^|\/)\.env(\.|$)/i, /\.(pem|key|p12|pfx|keystore|jks|crt|der)$/i, /(^|\/)id_(rsa|dsa|ecdsa|ed25519)/i, /(^|\/)(credentials|secrets?)(\.|$)/i, /(^|\/)\.npmrc$/i, /(^|\/)\.netrc$/i];
const BINARY = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|tgz|rar|7z|jar|exe|dll|so|dylib|bin|woff2?|ttf|otf|eot|mp[34]|mov|avi|wasm|class|o|a|psd|sqlite|db)$/i;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|vendor|\.next|coverage)\//;

function classify(path: string, size: number): string | null {
  if (SECRET.some((r) => r.test(path))) return "Looks like a secret";
  if (BINARY.test(path)) return "Binary file";
  if (SKIP_DIR.test(path)) return "Generated or vendored";
  if (size > MAX_FILE_BYTES) return `Larger than ${MAX_FILE_BYTES / 1024} KB`;
  for (const seg of path.split("/")) if (validateFileName(seg)) return "Unsupported name";
  return null;
}

async function gh<T>(url: string): Promise<T> {
  const resp = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "codesync-import",
      ...(env.githubToken ? { authorization: `Bearer ${env.githubToken}` } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (resp.status === 404) throw new HttpError(404, "Repository or path not found. Only public repositories are supported.", "gh_not_found");
  if (resp.status === 403 || resp.status === 429) throw new HttpError(429, "GitHub rate limit reached. Try again later.", "gh_rate_limited");
  if (!resp.ok) throw new HttpError(502, `GitHub returned ${resp.status}`, "gh_error");
  return (await resp.json()) as T;
}

async function rawText(repo: string, ref: string, path: string): Promise<string> {
  const url = `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new HttpError(502, `Could not download ${path}`, "gh_error");
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.byteLength > MAX_FILE_BYTES) throw badRequest(`${path} is too large`);
  if (buf.includes(0)) throw badRequest(`${path} looks like a binary file`);
  return buf.toString("utf8");
}

async function resolveRef(repo: string, ref?: string) {
  if (ref) return ref;
  const meta = await gh<{ default_branch: string; private: boolean }>(`https://api.github.com/repos/${repo}`);
  if (meta.private) throw badRequest("Only public repositories can be imported");
  return meta.default_branch;
}

export function githubRouter(db: Db, docs: DocManager, rt: () => Realtime | null) {
  const r = Router();

  r.get("/github/tree", asyncHandler(async (req, res) => {
    requireUser(req);
    const { repo, ref } = parse(githubTreeSchema, req.query);
    const branch = await resolveRef(repo, ref);
    const tree = await gh<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
      `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );
    const files = tree.tree
      .filter((n) => n.type === "blob")
      .slice(0, 2000)
      .map((n) => ({ path: n.path, size: n.size ?? 0, skip: classify(n.path, n.size ?? 0) }));
    res.json({ repo, ref: branch, truncated: tree.truncated, files, limits: { maxFiles: MAX_FILES, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES } });
  }));

  r.get("/github/file", asyncHandler(async (req, res) => {
    requireUser(req);
    const { repo, ref } = parse(githubTreeSchema, req.query);
    const path = String(req.query.path ?? "");
    if (!path || classify(path, 0)) throw badRequest("That file cannot be previewed");
    const branch = await resolveRef(repo, ref);
    const text = await rawText(repo, branch, path);
    res.json({ path, text: text.split("\n").slice(0, 400).join("\n"), lines: text.split("\n").length });
  }));

  r.post("/rooms/:id/import", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const access = await requireAccess(db, req.params.id as string, me.id, "file:write");
    const input = parse(githubImportSchema, req.body);
    if (input.paths.length > MAX_FILES) throw badRequest(`Import at most ${MAX_FILES} files at once`);
    for (const p of input.paths) {
      const why = classify(p, 0);
      if (why) throw badRequest(`${p}: ${why}`);
    }
    const ref = await resolveRef(input.repo, input.ref);

    // Detect conflicts before downloading anything.
    const conflicts: string[] = [];
    const existingByPath = new Map<string, string>();
    for (const p of input.paths) {
      const segs = p.split("/");
      let parentId: string | null = null;
      let found: { id: string; kind: string } | null = null;
      for (let i = 0; i < segs.length; i++) {
        found = await db.file.findFirst({ where: { roomId: access.roomId, siblingKey: siblingKey(parentId, segs[i]!) }, select: { id: true, kind: true } });
        if (!found) break;
        parentId = found.id;
      }
      if (found && found.kind === "file") { conflicts.push(p); existingByPath.set(p, found.id); }
    }
    if (conflicts.length && !input.replaceExisting) throw conflict("Some files already exist in this room", { conflicts });

    let total = 0;
    const texts: { path: string; text: string }[] = [];
    for (const p of input.paths) {
      const text = await rawText(input.repo, ref, p);
      total += Buffer.byteLength(text);
      if (total > MAX_TOTAL_BYTES) throw badRequest("The selected files are larger than 1 MB in total");
      texts.push({ path: p, text });
    }

    const created: string[] = [];
    const replaced: string[] = [];
    for (const { path, text } of texts) {
      const existingId = existingByPath.get(path);
      if (existingId) {
        const current = await docs.text(existingId);
        const file = await db.file.findUniqueOrThrow({ where: { id: existingId } });
        await db.snapshot.create({ data: { fileId: existingId, generation: file.generation, label: `Before GitHub import`, text: current, creatorId: me.id, kind: "pre-restore" } });
        const { generation } = await docs.restore(existingId, text);
        rt()?.emitRoom(access.roomId, "file:rebind", { fileId: existingId, generation, restoredFrom: `${input.repo}@${ref}`, by: me.displayName });
        replaced.push(path);
      } else {
        const segs = path.split("/");
        const parentId = await ensureFolders(db, docs, access.roomId, segs.slice(0, -1));
        await createNode(db, docs, access.roomId, { name: segs.at(-1)!, kind: "file", parentId, content: text });
        created.push(path);
      }
    }
    rt()?.emitRoom(access.roomId, "files:changed", { roomId: access.roomId, files: await listFiles(db, access.roomId), by: me.id });
    res.json({ created, replaced, ref });
  }));

  return r;
}

import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { reportError } from "../lib/log.js";

const clientErrorSchema = z.object({
  message: z.string().trim().min(1).max(500),
  stack: z.string().max(4000).optional(),
  url: z.string().max(500).optional(),
  kind: z.enum(["error", "unhandledrejection", "boundary"]).default("error"),
  release: z.string().max(64).optional(),
});

/** Browser errors are forwarded to the same log and alert webhook as server errors. */
export function telemetryRouter() {
  const r = Router();
  const limiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false });
  r.post("/client-errors", limiter, (req, res) => {
    const parsed = clientErrorSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ error: { code: "invalid", message: "Invalid error report" } });
    const { message, stack, url, kind, release } = parsed.data;
    // Keep only the path: query strings and fragments can carry tokens (invite, reset).
    const path = url ? safePath(url) : undefined;
    reportError("web", message, { kind, path, release, stack: stack?.split("\n").slice(0, 8).join("\n"), userId: req.user?.id });
    res.status(204).end();
  });
  return r;
}

function safePath(url: string) {
  try { return new URL(url).pathname; } catch { return url.split(/[?#]/)[0]; }
}

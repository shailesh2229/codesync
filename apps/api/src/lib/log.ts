import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

type Level = "info" | "warn" | "error";
const json = process.env.LOG_FORMAT === "json" || process.env.NODE_ENV === "production";

/** Structured log line. Never pass bodies, source code, chat text, cookies or tokens. */
export function log(level: Level, message: string, fields: Record<string, unknown> = {}) {
  if (process.env.VITEST && level !== "error") return;
  if (json) {
    console[level === "info" ? "log" : level](JSON.stringify({ level, message, time: new Date().toISOString(), ...fields }));
  } else {
    const extra = Object.keys(fields).length ? " " + Object.entries(fields).map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`).join(" ") : "";
    console[level === "info" ? "log" : level](`[api] ${message}${extra}`);
  }
}

/**
 * Optional error alerting: POSTs a JSON summary to ERROR_WEBHOOK_URL (Slack, Discord,
 * or any collector). Rate-limited so an error storm cannot flood the endpoint.
 */
let sent: number[] = [];
export function reportError(source: "api" | "socket" | "web", message: string, fields: Record<string, unknown> = {}) {
  log("error", message, { source, ...fields });
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const now = Date.now();
  sent = sent.filter((t) => now - t < 60_000);
  if (sent.length >= 10) return;
  sent.push(now);
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: `[CodeSync ${source}] ${message}`, source, message, ...fields, time: new Date().toISOString() }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {});
}

/**
 * Request log with a request id (echoed as X-Request-Id). It never includes bodies,
 * query strings, cookies or tokens.
 */
export function requestLog(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  const incoming = req.headers["x-request-id"];
  const id = typeof incoming === "string" && /^[\w-]{6,64}$/.test(incoming) ? incoming : randomUUID();
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  res.on("finish", () => {
    if (process.env.VITEST) return;
    const path = req.originalUrl.split("?")[0]!.replace(/\/invites\/[^/]+$/, "/invites/:token");
    log("info", `${req.method} ${path} ${res.statusCode}`, { ms: Math.round(performance.now() - start), ...(json ? { requestId: id } : {}) });
  });
  next();
}

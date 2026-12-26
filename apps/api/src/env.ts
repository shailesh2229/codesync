import { readFileSync, existsSync } from "node:fs";

// Minimal .env loader (no dependency); real environment variables win.
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!;
  }
}

const isProd = process.env.NODE_ENV === "production";

export const env = {
  isProd,
  /** Sign-in/registration attempts per IP per 15 minutes. Looser in development for local testing. */
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT ?? (isProd ? 30 : 300)),
  isTest: process.env.NODE_ENV === "test" || process.env.VITEST === "true",
  port: Number(process.env.PORT ?? 4100),
  databaseUrl: process.env.DATABASE_URL ?? "",
  webOrigins: (process.env.WEB_ORIGIN ?? "http://localhost:3200").split(",").map((s) => s.trim()).filter(Boolean),
  /** Several copies of this API may run at once on the same database. */
  cluster: process.env.CLUSTER === "true",
  sessionDays: 30,
  cookieName: "cs_session",
  pistonUrl: process.env.PISTON_URL || null,
  aiModel: process.env.AI_MODEL || "claude-opus-5-5",
  aiEnabled: process.env.AI_ENABLED !== "false" && Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.AI_ENABLED === "true"),
  aiPerHour: Number(process.env.AI_PER_HOUR ?? 20),
  githubToken: process.env.GITHUB_TOKEN || null,
  /** Public URL of this API, used for OAuth callbacks. */
  apiPublicUrl: (process.env.API_PUBLIC_URL || `http://localhost:${process.env.PORT ?? 4100}`).replace(/\/$/, ""),
  githubClientId: process.env.GITHUB_CLIENT_ID || null,
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET || null,
  /** Email delivery: SMTP_URL (smtp://user:pass@host:587) or RESEND_API_KEY. */
  smtpUrl: process.env.SMTP_URL || null,
  resendApiKey: process.env.RESEND_API_KEY || null,
  mailFrom: process.env.MAIL_FROM || "CodeSync <no-reply@codesync.local>",
  /** When true, unverified accounts cannot create rooms or invites. */
  requireVerifiedEmail: process.env.REQUIRE_VERIFIED_EMAIL === "true",
  guestHours: Number(process.env.GUEST_HOURS ?? 24),
  demoHours: Number(process.env.DEMO_HOURS ?? 2),
  /** Days to keep the edit journal for session playback. */
  playbackRetentionDays: Number(process.env.PLAYBACK_RETENTION_DAYS ?? 14),
};

/** The web app's origin used in emails and redirects. */
export const webOrigin = () => env.webOrigins[0] ?? "http://localhost:3200";

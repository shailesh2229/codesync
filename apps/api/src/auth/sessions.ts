import type { Request, Response, NextFunction } from "express";
import { env } from "../env.js";
import type { Db } from "../lib/db.js";
import { digest, newToken } from "../lib/tokens.js";
import { unauthorized } from "../lib/http.js";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  sessionId: string;
  isGuest: boolean;
  emailVerified: boolean;
  expiresAt: Date | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

export async function createSession(db: Db, userId: string, ttlMs = env.sessionDays * 24 * 3600 * 1000) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + ttlMs);
  const session = await db.session.create({ data: { tokenDigest: digest(token), userId, expiresAt } });
  return { token, session };
}

export function setSessionCookie(res: Response, token: string, maxAgeMs = env.sessionDays * 24 * 3600 * 1000) {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    path: "/",
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(env.cookieName, { path: "/", httpOnly: true, sameSite: "lax", secure: env.isProd });
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export async function resolveSession(db: Db, token: string | null): Promise<AuthUser | null> {
  if (!token || token.length > 200) return null;
  const session = await db.session.findUnique({ where: { tokenDigest: digest(token) }, include: { user: true } });
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  if (session.user.expiresAt && session.user.expiresAt.getTime() < Date.now()) return null;
  // Touch at most once a minute.
  if (Date.now() - session.lastSeenAt.getTime() > 60_000) {
    db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
  }
  return toAuthUser(session.user, session.id);
}

export function toAuthUser(u: { id: string; email: string; displayName: string; isGuest: boolean; emailVerifiedAt: Date | null; expiresAt: Date | null }, sessionId: string): AuthUser {
  return { id: u.id, email: u.email, displayName: u.displayName, sessionId, isGuest: u.isGuest, emailVerified: Boolean(u.emailVerifiedAt), expiresAt: u.expiresAt };
}

/** The user object returned to the web app. Guests have no real email address. */
export function publicUser(u: AuthUser | { id: string; email: string; displayName: string; isGuest: boolean; emailVerifiedAt?: Date | null; emailVerified?: boolean; expiresAt: Date | null }) {
  const verified = "emailVerified" in u && u.emailVerified !== undefined ? u.emailVerified : Boolean((u as { emailVerifiedAt?: Date | null }).emailVerifiedAt);
  return {
    id: u.id,
    email: u.isGuest ? null : u.email,
    displayName: u.displayName,
    isGuest: u.isGuest,
    emailVerified: verified,
    expiresAt: u.expiresAt ? u.expiresAt.toISOString() : null,
  };
}

export function sessionMiddleware(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = (req.cookies?.[env.cookieName] as string | undefined) ?? null;
      const user = await resolveSession(db, token);
      if (user) req.user = user;
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function requireUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

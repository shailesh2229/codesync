import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import {
  forgotSchema, guestJoinSchema, loginSchema, registerSchema, resetSchema, updateMeSchema, upgradeGuestSchema, verifyEmailSchema,
} from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { asyncHandler, badRequest, conflict, HttpError, parse, unauthorized } from "../lib/http.js";
import { clearSessionCookie, createSession, publicUser, requireUser, setSessionCookie } from "./sessions.js";
import { digest, newToken } from "../lib/tokens.js";
import { env, webOrigin } from "../env.js";
import { actionEmail, mailProvider, sendMail } from "../lib/mailer.js";
import { log } from "../lib/log.js";
import type { Realtime } from "../collab/realtime.js";
import { githubEnabled, githubRoutes } from "./github.js";
import { createGuest, guestName } from "./guests.js";

const ARGON = { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
export const RESET_TTL_MS = 30 * 60 * 1000;
export const VERIFY_TTL_MS = 24 * 3600 * 1000;

export const hashPassword = (password: string) => hash(password, ARGON);

// A precomputed hash keeps login timing similar for unknown emails.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hash("not-a-real-password", ARGON));

/** Creates a verification token and emails the link. Failures are logged, not thrown. */
export async function sendVerification(db: Db, user: { id: string; email: string }) {
  const token = newToken();
  await db.emailVerification.create({ data: { userId: user.id, tokenDigest: digest(token), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) } });
  const link = `${webOrigin()}/verify#${token}`;
  const body = actionEmail({
    heading: "Confirm your email",
    body: "Confirm this address to finish setting up your CodeSync account.",
    action: "Confirm email",
    link,
    footer: "The link expires in 24 hours. If you didn't create an account, you can ignore this email.",
  });
  try {
    await sendMail({ to: user.email, subject: "Confirm your CodeSync email", ...body, link });
  } catch (e) {
    log("error", "verification email failed", { error: (e as Error).message });
  }
}

export function authRouter(db: Db, realtime: () => Realtime | null) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.isTest ? 1000 : env.authRateLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many attempts. Wait a few minutes and try again.", code: "rate_limited" },
  });

  const signIn = async (res: Response, userId: string, ttlMs?: number) => {
    const { token } = await createSession(db, userId, ttlMs);
    setSessionCookie(res, token, ttlMs);
  };

  r.get("/providers", (_req, res) => {
    const provider = mailProvider();
    res.json({ github: githubEnabled(), mail: provider, devMailbox: provider === "dev-outbox", requireVerifiedEmail: env.requireVerifiedEmail });
  });

  r.post("/register", limiter, asyncHandler(async (req, res) => {
    const input = parse(registerSchema, req.body);
    const existing = await db.user.findUnique({ where: { email: input.email } });
    if (existing) throw conflict("An account with this email already exists", { fields: { email: "Already registered" } });
    const passwordHash = await hashPassword(input.password);
    const user = await db.user.create({ data: { email: input.email, displayName: input.displayName, passwordHash } });
    await signIn(res, user.id);
    await sendVerification(db, user);
    res.status(201).json({ user: publicUser(user) });
  }));

  r.post("/login", limiter, asyncHandler(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    const usable = user && user.passwordHash && !user.isGuest && !user.isBot;
    const ok = usable ? await verify(user.passwordHash!, input.password) : (await verify(await getDummyHash(), input.password), false);
    if (!user || !ok) throw new HttpError(401, "Email or password is incorrect", "invalid_credentials");
    await signIn(res, user.id);
    res.json({ user: publicUser(user) });
  }));

  /** Starts a guest session (no registration) so invite links and demos work right away. */
  r.post("/guest", limiter, asyncHandler(async (req, res) => {
    if (req.user) return res.json({ user: publicUser(req.user) });
    const input = parse(guestJoinSchema, req.body ?? {});
    const ttl = env.guestHours * 3600 * 1000;
    const user = await createGuest(db, input.displayName ?? guestName(), ttl);
    await signIn(res, user.id, ttl);
    res.status(201).json({ user: publicUser(user) });
  }));

  /** Turns a guest into a regular account, keeping their rooms. */
  r.post("/upgrade", limiter, asyncHandler(async (req, res) => {
    const me = requireUser(req);
    if (!me.isGuest) throw badRequest("You already have an account");
    const input = parse(upgradeGuestSchema, req.body);
    const taken = await db.user.findUnique({ where: { email: input.email } });
    if (taken) throw conflict("An account with this email already exists", { fields: { email: "Already registered. Sign in instead." } });
    const passwordHash = await hashPassword(input.password);
    const user = await db.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: me.id },
        data: { email: input.email, displayName: input.displayName, passwordHash, isGuest: false, expiresAt: null },
      });
      // Their demo rooms become ordinary rooms that no longer expire.
      await tx.room.updateMany({ where: { ownerId: me.id }, data: { expiresAt: null, demo: null } });
      await tx.session.updateMany({ where: { userId: me.id }, data: { expiresAt: new Date(Date.now() + env.sessionDays * 24 * 3600 * 1000) } });
      return u;
    });
    const token = req.cookies?.[env.cookieName] as string | undefined;
    if (token) setSessionCookie(res, token);
    realtime()?.renameUser(me.id, user.displayName);
    await sendVerification(db, user);
    res.json({ user: publicUser(user) });
  }));

  r.post("/logout", asyncHandler(async (req, res) => {
    if (req.user) {
      await db.session.deleteMany({ where: { id: req.user.sessionId } });
      realtime()?.disconnectSession(req.user.sessionId);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  /** Signs out every device and closes every live connection. */
  r.post("/logout-all", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const { count } = await db.session.deleteMany({ where: { userId: me.id } });
    realtime()?.disconnectUser(me.id, "signed_out_everywhere");
    clearSessionCookie(res);
    res.json({ ok: true, sessions: count });
  }));

  r.get("/me", asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorized();
    res.json({ user: publicUser(req.user) });
  }));

  r.patch("/me", asyncHandler(async (req, res) => {
    const me = requireUser(req);
    const input = parse(updateMeSchema, req.body);
    const user = await db.user.update({ where: { id: me.id }, data: { displayName: input.displayName } });
    realtime()?.renameUser(me.id, user.displayName);
    res.json({ user: publicUser(user) });
  }));

  r.post("/verify", limiter, asyncHandler(async (req, res) => {
    const input = parse(verifyEmailSchema, req.body);
    const record = await db.emailVerification.findUnique({ where: { tokenDigest: digest(input.token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw badRequest("This confirmation link is invalid or has expired. Send a new one from your dashboard.");
    }
    await db.$transaction([
      db.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } }),
      db.emailVerification.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } }),
    ]);
    res.json({ ok: true });
  }));

  r.post("/verify/resend", limiter, asyncHandler(async (req, res) => {
    const me = requireUser(req);
    if (me.isGuest) throw badRequest("Create an account first");
    if (me.emailVerified) return res.json({ ok: true, alreadyVerified: true });
    const recent = await db.emailVerification.count({ where: { userId: me.id, createdAt: { gt: new Date(Date.now() - 60_000) } } });
    if (recent) throw new HttpError(429, "We just sent a link. Wait a minute before asking for another.", "rate_limited");
    await sendVerification(db, me);
    res.json({ ok: true, devMailbox: mailProvider() === "dev-outbox" });
  }));

  r.post("/forgot", limiter, asyncHandler(async (req, res) => {
    const input = parse(forgotSchema, req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    if (user && !user.isGuest && !user.isBot) {
      const token = newToken();
      await db.passwordReset.create({
        data: { userId: user.id, tokenDigest: digest(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
      });
      const link = `${webOrigin()}/reset#${token}`;
      const body = actionEmail({
        heading: "Reset your password",
        body: "Someone asked to reset the password for your CodeSync account. Choose a new password with the button below.",
        action: "Choose a new password",
        link,
        footer: "The link expires in 30 minutes and works once. Resetting signs you out on every device. If you didn't ask for this, ignore this email.",
      });
      try {
        await sendMail({ to: user.email, subject: "Reset your CodeSync password", ...body, link });
      } catch (e) {
        log("error", "password reset email failed", { error: (e as Error).message });
      }
    }
    // Same response either way so the endpoint does not reveal which emails exist.
    res.json({ ok: true, devMailbox: mailProvider() === "dev-outbox" });
  }));

  r.post("/reset", limiter, asyncHandler(async (req, res) => {
    const input = parse(resetSchema, req.body);
    const record = await db.passwordReset.findUnique({ where: { tokenDigest: digest(input.token) } });
    if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
      throw badRequest("This reset link is invalid or has expired. Request a new one.");
    }
    const passwordHash = await hashPassword(input.password);
    const user = await db.user.findUnique({ where: { id: record.userId }, select: { emailVerifiedAt: true } });
    await db.$transaction([
      // Opening the emailed link also proves the address.
      db.user.update({ where: { id: record.userId }, data: { passwordHash, ...(user?.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }) } }),
      db.passwordReset.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } }),
      db.session.deleteMany({ where: { userId: record.userId } }),
    ]);
    realtime()?.disconnectUser(record.userId, "password_changed");
    res.json({ ok: true });
  }));

  githubRoutes(r, db, signIn as (res: Response, userId: string) => Promise<void>);
  return r;
}

export type SignIn = (res: Response, userId: string) => Promise<void>;
export type { Request };

import type { Response, Router } from "express";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { Db } from "../lib/db.js";
import { asyncHandler, HttpError } from "../lib/http.js";
import { env, webOrigin } from "../env.js";
import { log } from "../lib/log.js";

const STATE_COOKIE = "cs_gh_state";

export const githubEnabled = () => Boolean(env.githubClientId && env.githubClientSecret);

/** Only same-site relative paths are allowed as post-login destinations. */
export function safeNext(next: unknown): string {
  const s = typeof next === "string" ? next : "";
  return /^\/(?!\/)[\w\-/?=&#.%]*$/.test(s) ? s : "/dashboard";
}

function sameState(a: string, b: string) {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

interface GhUser { id: number; login: string; name: string | null }
interface GhEmail { email: string; primary: boolean; verified: boolean }

/**
 * "Continue with GitHub" (OAuth web flow). Enabled when GITHUB_CLIENT_ID and
 * GITHUB_CLIENT_SECRET are set. Accounts are matched by GitHub id, then linked
 * by a verified primary email, otherwise created.
 */
export function githubRoutes(r: Router, db: Db, signIn: (res: Response, userId: string) => Promise<void>) {
  r.get("/github/start", (req, res, next) => {
    if (!githubEnabled()) return next(new HttpError(404, "GitHub sign-in is not configured", "not_configured"));
    const state = randomBytes(16).toString("base64url");
    const payload = `${state}.${Buffer.from(safeNext(req.query.next)).toString("base64url")}`;
    res.cookie(STATE_COOKIE, payload, { httpOnly: true, sameSite: "lax", secure: env.isProd, maxAge: 10 * 60 * 1000, path: "/api/v1/auth/github" });
    const url = new URL("https://github.com/login/oauth/authorize");
    url.searchParams.set("client_id", env.githubClientId!);
    url.searchParams.set("redirect_uri", `${env.apiPublicUrl}/api/v1/auth/github/callback`);
    url.searchParams.set("scope", "read:user user:email");
    url.searchParams.set("state", state);
    url.searchParams.set("allow_signup", "true");
    res.redirect(url.toString());
  });

  r.get("/github/callback", asyncHandler(async (req, res) => {
    const fail = (reason: string) => res.redirect(`${webOrigin()}/login?error=${encodeURIComponent(reason)}`);
    if (!githubEnabled()) return fail("github_disabled");
    const cookie = String(req.cookies?.[STATE_COOKIE] ?? "");
    res.clearCookie(STATE_COOKIE, { path: "/api/v1/auth/github" });
    const [state, nextB64] = cookie.split(".");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const returned = typeof req.query.state === "string" ? req.query.state : "";
    if (!state || !returned || !sameState(state, returned)) return fail("github_state");
    if (!code) return fail("github_denied");
    const next = safeNext(Buffer.from(nextB64 ?? "", "base64url").toString());

    try {
      const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ client_id: env.githubClientId, client_secret: env.githubClientSecret, code, redirect_uri: `${env.apiPublicUrl}/api/v1/auth/github/callback` }),
        signal: AbortSignal.timeout(10_000),
      });
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) return fail("github_token");
      const headers = { authorization: `Bearer ${tokenJson.access_token}`, accept: "application/vnd.github+json", "user-agent": "codesync" };
      const [ghUser, emails] = await Promise.all([
        fetch("https://api.github.com/user", { headers, signal: AbortSignal.timeout(10_000) }).then((r) => r.json() as Promise<GhUser>),
        fetch("https://api.github.com/user/emails", { headers, signal: AbortSignal.timeout(10_000) }).then((r) => r.json() as Promise<GhEmail[]>),
      ]);
      const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) : undefined;
      const githubId = String(ghUser.id);

      let user = await db.user.findUnique({ where: { githubId } });
      if (!user && primary) {
        const byEmail = await db.user.findUnique({ where: { email: primary.email.toLowerCase() } });
        if (byEmail && !byEmail.isGuest && !byEmail.isBot) {
          user = await db.user.update({ where: { id: byEmail.id }, data: { githubId, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date() } });
        }
      }
      if (!user) {
        if (!primary) return fail("github_email");
        user = await db.user.create({
          data: { email: primary.email.toLowerCase(), displayName: (ghUser.name || ghUser.login).slice(0, 40), githubId, emailVerifiedAt: new Date() },
        });
      }
      await signIn(res, user.id);
      res.redirect(`${webOrigin()}${next}`);
    } catch (e) {
      log("error", "github sign-in failed", { error: (e as Error).message });
      fail("github_error");
    }
  }));
}

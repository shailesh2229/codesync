"use client";

import { useEffect, useState } from "react";
import { GithubIcon } from "@/components/app/github-icon";
import { Button } from "@/components/ui/button";
import { api, apiUrl } from "@/lib/api";

/** Rendered only when the API has GitHub OAuth configured. */
export function GithubButton() {
  const [enabled, setEnabled] = useState(false);
  const [next, setNext] = useState("/dashboard");
  useEffect(() => {
    api<{ github: boolean }>("/auth/providers").then((p) => setEnabled(p.github), () => setEnabled(false));
    const stored = sessionStorage.getItem("cs:next");
    if (stored?.startsWith("/") && !stored.startsWith("//")) setNext(stored);
  }, []);
  if (!enabled) return null;
  return (
    <>
      <Button asChild variant="outline" className="h-10 border-white/12 bg-white/[0.03]">
        <a href={apiUrl(`/auth/github/start?next=${encodeURIComponent(next)}`)}><GithubIcon className="size-4" /> Continue with GitHub</a>
      </Button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-white/10" /> or with email <span className="h-px flex-1 bg-white/10" />
      </div>
    </>
  );
}

const OAUTH_ERRORS: Record<string, string> = {
  github_disabled: "GitHub sign-in isn't set up on this server.",
  github_state: "The GitHub sign-in took too long or came from another tab. Try again.",
  github_denied: "GitHub sign-in was cancelled.",
  github_token: "GitHub didn't accept the sign-in. Try again.",
  github_email: "Your GitHub account has no verified email address. Add one on GitHub, or sign up with email.",
  github_error: "Something went wrong talking to GitHub. Try again.",
};

/** Reads ?error= left by the GitHub callback, then removes it from the address bar. */
export function useOauthError() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("error");
    if (!code) return;
    setMessage(OAUTH_ERRORS[code] ?? "Sign-in failed. Try again.");
    url.searchParams.delete("error");
    window.history.replaceState(null, "", url.pathname + url.search);
  }, []);
  return message;
}

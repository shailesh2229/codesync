"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./auth";

/** Redirects to sign-in (remembering where to come back to) when there is no session. */
export function useRequireAuth() {
  const auth = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!auth.loading && !auth.user) {
      const next = window.location.pathname + window.location.search + window.location.hash;
      sessionStorage.setItem("cs:next", next);
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    }
  }, [auth.loading, auth.user, router]);
  return auth;
}

export function consumeNext(fallback = "/dashboard") {
  const stored = sessionStorage.getItem("cs:next");
  sessionStorage.removeItem("cs:next");
  if (stored && stored.startsWith("/") && !stored.startsWith("//")) return stored;
  return fallback;
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Lock, PencilLine, XCircle, Radio } from "lucide-react";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { FullPageSpinner, Spinner } from "@/components/app/spinner";
import { useAuth } from "@/lib/auth";
import { Field } from "@/components/app/field";
import type { User } from "@/lib/types";
import { api, ApiError } from "@/lib/api";

interface Preview { room: { id: string; name: string; ownerName: string; recordPlayback?: boolean }; role: "editor" | "viewer"; expiresAt: string; playbackRetentionDays?: number | null }

export default function JoinPage() {
  const { user, loading, setUser } = useAuth();
  const [guestName, setGuestName] = useState("");
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The invite token lives in the URL fragment, so it is never sent to any server log.
  useEffect(() => {
    const t = window.location.hash.replace(/^#/, "") || sessionStorage.getItem("cs:invite");
    if (t) sessionStorage.setItem("cs:invite", t);
    setToken(t);
  }, []);

  // The preview works before signing in, so people can decide how to join.
  useEffect(() => {
    if (!token) return;
    api<Preview>("/invites/preview", { method: "POST", body: { token } }).then(setPreview, (e: ApiError) => setError(e.message));
  }, [token]);

  const joinAsGuest = async () => {
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/auth/guest", { method: "POST", body: guestName.trim() ? { displayName: guestName.trim() } : {} });
      setUser(res.user);
      const joined = await api<{ roomId: string }>("/invites/redeem", { method: "POST", body: { token } });
      sessionStorage.removeItem("cs:invite");
      router.replace(`/room/${joined.roomId}`);
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  const signInFirst = (path: "/login" | "/register") => {
    sessionStorage.setItem("cs:next", "/join");
    router.push(path);
  };

  const accept = async () => {
    setBusy(true);
    try {
      const res = await api<{ roomId: string }>("/invites/redeem", { method: "POST", body: { token } });
      sessionStorage.removeItem("cs:invite");
      router.replace(`/room/${res.roomId}`);
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };

  if (loading) return <FullPageSpinner />;

  return (
    <div className="relative grid min-h-dvh place-items-center px-5">
      <div className="absolute inset-0 bg-[radial-gradient(50%_40%_at_50%_0%,rgba(124,108,242,0.2),transparent_70%)]" aria-hidden="true" />
      <div className="absolute top-6 left-6"><Logo href="/dashboard" /></div>
      <main className="relative w-full max-w-md rounded-2xl border border-white/[0.08] bg-card p-8 text-center shadow-2xl">
        {!token ? (
          <Problem message="This page needs an invite link. Ask the room owner to share one." />
        ) : error ? (
          <Problem message={error} />
        ) : !preview ? (
          <div className="py-10"><Spinner className="size-6 text-brand" /></div>
        ) : (
          <>
            <span className="mx-auto mb-5 inline-flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-brand-soft font-mono text-lg font-semibold text-brand">
              {preview.room.name.slice(0, 2).toUpperCase()}
            </span>
            <p className="text-sm text-muted-foreground">{preview.room.ownerName} invited you to</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{preview.room.name}</h1>
            <div className="mx-auto mt-6 flex max-w-xs items-start gap-3 rounded-xl border border-white/[0.08] bg-surface-2 p-3 text-left text-sm">
              {preview.role === "editor" ? <PencilLine className="mt-0.5 size-4 shrink-0 text-info" /> : <Eye className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
              <span>
                You&apos;ll join as an <strong className="capitalize">{preview.role}</strong>.{" "}
                <span className="text-muted-foreground">{preview.role === "editor" ? "You can edit files, run code and chat." : "You can read files and chat, but not edit."}</span>
              </span>
            </div>
            {preview.room.recordPlayback && (
              <p className="mx-auto mt-3 flex max-w-xs items-start gap-2 text-left text-xs leading-relaxed text-muted-foreground" data-testid="join-recording-notice">
                <Radio className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
                <span>
                  This room records edits for session playback. The history is kept for {preview.playbackRetentionDays ?? 14} days, and the owner can turn recording off.
                </span>
              </p>
            )}
            {user ? (
              <>
                <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3" /> Joining as {user.displayName} · link expires {new Date(preview.expiresAt).toLocaleDateString()}
                </p>
                <div className="mt-7 flex justify-center gap-2">
                  <Button variant="ghost" asChild><Link href="/dashboard">Not now</Link></Button>
                  <Button onClick={accept} disabled={busy}>{busy ? <Spinner label="Joining" /> : "Join room"}</Button>
                </div>
              </>
            ) : (
              <div className="mt-6 grid gap-3 text-left">
                <Field label="Your name (shown to others)" placeholder="Optional, we'll pick one" value={guestName} onChange={(e) => setGuestName(e.target.value)} maxLength={40} />
                <Button onClick={joinAsGuest} disabled={busy} className="h-10" data-testid="join-guest">{busy ? <Spinner label="Joining" /> : "Continue as guest"}</Button>
                <p className="text-center text-xs text-foreground/60">Guest access lasts 24 hours. You can save your work by creating an account later.</p>
                <div className="flex items-center justify-center gap-1 text-sm">
                  <Button variant="link" className="px-1" onClick={() => signInFirst("/login")}>Sign in</Button>
                  <span className="text-muted-foreground">or</span>
                  <Button variant="link" className="px-1" onClick={() => signInFirst("/register")}>create an account</Button>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <div className="py-4">
      <XCircle className="mx-auto mb-4 size-10 text-destructive" />
      <h1 className="text-lg font-semibold">Can&apos;t use this invite</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      <Button asChild variant="secondary" className="mt-6"><Link href="/dashboard">Go to your rooms</Link></Button>
    </div>
  );
}

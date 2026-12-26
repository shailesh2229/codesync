"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { PasswordField } from "@/components/auth/password-field";
import { FormError } from "@/components/auth/form-error";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";

export default function ResetPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    // Links carry the token in the fragment (never sent to servers); older links used ?token=.
    setToken(window.location.hash.replace(/^#/, "") || new URLSearchParams(window.location.search).get("token"));
    // Keep the token out of browser history once read.
    window.history.replaceState(null, "", "/reset");
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/auth/reset", { method: "POST", body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Choose a new password" subtitle="Signing in again is required on every device afterwards.">
      {done ? (
        <div className="grid gap-4">
          <div className="flex gap-3 rounded-xl border border-success/25 bg-success/10 p-4 text-sm">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            <p>Your password was changed.</p>
          </div>
          <Button asChild className="h-10"><Link href="/login">Sign in</Link></Button>
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <FormError message={!token ? "This page needs the link from the reset email." : error && !Object.keys(error.fields).length ? error.message : null} />
          <PasswordField label="New password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={error?.fields.password} hint="At least 8 characters." autoFocus />
          <Button type="submit" className="h-10" disabled={busy || !token}>{busy ? <Spinner label="Saving" /> : "Save new password"}</Button>
        </form>
      )}
    </AuthShell>
  );
}

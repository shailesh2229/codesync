"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Field } from "@/components/app/field";
import { PasswordField } from "@/components/auth/password-field";
import { FormError } from "@/components/auth/form-error";
import { GithubButton, useOauthError } from "@/components/auth/github-button";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { consumeNext } from "@/lib/use-require-auth";
import type { User } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, setUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const oauthError = useOauthError();

  useEffect(() => {
    if (!loading && user && !user.isGuest) router.replace(consumeNext());
  }, [loading, user, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: User }>("/auth/login", { method: "POST", body: { email, password } });
      setUser(res.user);
      router.replace(consumeNext());
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to open your rooms." footer={<>New to CodeSync? <Link href="/register" className="font-medium text-brand hover:underline">Create an account</Link></>}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <GithubButton />
        <FormError message={error && !Object.keys(error.fields).length ? error.message : oauthError} />
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={error?.fields.email} autoFocus />
        <div className="grid gap-1.5">
          <PasswordField label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={error?.fields.password} />
          <Link href="/forgot" className="justify-self-end text-[12.5px] text-muted-foreground hover:text-foreground">Forgot password?</Link>
        </div>
        <Button type="submit" className="h-10" disabled={busy}>{busy ? <Spinner label="Signing in" /> : "Sign in"}</Button>
      </form>
    </AuthShell>
  );
}

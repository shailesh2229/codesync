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

export default function RegisterPage() {
  const router = useRouter();
  const { user, loading, setUser } = useAuth();
  const [form, setForm] = useState({ displayName: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const oauthError = useOauthError();

  useEffect(() => {
    if (!loading && user && !user.isGuest) router.replace(consumeNext());
  }, [loading, user, router]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: User }>("/auth/register", { method: "POST", body: form });
      setUser(res.user);
      router.replace(consumeNext());
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  const strength = form.password.length === 0 ? null : form.password.length < 8 ? "Too short" : form.password.length < 12 ? "Okay" : "Strong";

  return (
    <AuthShell title="Create your account" subtitle="It takes less than a minute." footer={<>Already have an account? <Link href="/login" className="font-medium text-brand hover:underline">Sign in</Link></>}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <GithubButton />
        <FormError message={error && !Object.keys(error.fields).length ? error.message : oauthError} />
        <Field label="Display name" autoComplete="nickname" required value={form.displayName} onChange={set("displayName")} error={error?.fields.displayName} hint="Shown next to your cursor." autoFocus />
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} error={error?.fields.email} />
        <PasswordField label="Password" autoComplete="new-password" required value={form.password} onChange={set("password")} error={error?.fields.password} hint={strength ? `${strength} · at least 8 characters` : "At least 8 characters."} />
        <Button type="submit" className="h-10" disabled={busy}>{busy ? <Spinner label="Creating account" /> : "Create account"}</Button>
      </form>
    </AuthShell>
  );
}

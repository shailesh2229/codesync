"use client";

import Link from "next/link";
import { useState } from "react";
import { MailCheck } from "lucide-react";
import { AuthShell } from "@/components/auth/auth-shell";
import { Field } from "@/components/app/field";
import { FormError } from "@/components/auth/form-error";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";

interface Mail { to: string; subject: string; link: string; createdAt: string }

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [devMail, setDevMail] = useState<Mail | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ devMailbox: boolean }>("/auth/forgot", { method: "POST", body: { email } });
      setSent(true);
      if (res.devMailbox) {
        const { messages } = await api<{ messages: Mail[] }>("/dev/outbox");
        setDevMail(messages.find((m) => m.to === email.trim().toLowerCase()) ?? null);
      }
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Reset your password" subtitle="We'll send a link that works for 30 minutes." footer={<Link href="/login" className="font-medium text-brand hover:underline">Back to sign in</Link>}>
      {sent ? (
        <div className="grid gap-4">
          <div className="flex gap-3 rounded-xl border border-success/25 bg-success/10 p-4 text-sm">
            <MailCheck className="mt-0.5 size-5 shrink-0 text-success" />
            <p>If an account exists for <strong>{email}</strong>, a reset link is on its way.</p>
          </div>
          {devMail && (
            <div className="rounded-xl border border-dashed border-white/15 p-4 text-sm">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Development mailbox</p>
              <p className="mb-3 text-muted-foreground">No email provider is configured, so the message is shown here.</p>
              <Button asChild size="sm" variant="secondary"><a href={devMail.link}>Open reset link</a></Button>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <FormError message={error && !Object.keys(error.fields).length ? error.message : null} />
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={error?.fields.email} autoFocus />
          <Button type="submit" className="h-10" disabled={busy}>{busy ? <Spinner label="Sending" /> : "Send reset link"}</Button>
        </form>
      )}
    </AuthShell>
  );
}

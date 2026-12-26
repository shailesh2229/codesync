"use client";

import { useState } from "react";
import { MailWarning, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { UpgradeDialog } from "@/components/app/upgrade-dialog";
import { api, ApiError } from "@/lib/api";
import { timeUntil } from "@/lib/format";
import type { User } from "@/lib/types";

/** Nudges guests to save their work and new accounts to confirm their email. */
export function AccountBanner({ user }: { user: User }) {
  const [upgrade, setUpgrade] = useState(false);
  const [sent, setSent] = useState(false);

  if (user.isGuest) {
    return (
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-brand/30 bg-brand-soft px-4 py-3 text-sm sm:flex-row sm:items-center">
        <Save className="hidden size-4 shrink-0 text-brand sm:block" aria-hidden="true" />
        <p className="flex-1">
          You&apos;re using a guest session{user.expiresAt ? <>, which ends {timeUntil(user.expiresAt)}</> : null}. Create an account to keep your rooms.
        </p>
        <Button size="sm" onClick={() => setUpgrade(true)}>Save your work</Button>
        <UpgradeDialog open={upgrade} onOpenChange={setUpgrade} />
      </div>
    );
  }
  if (user.emailVerified) return null;

  const resend = async () => {
    try {
      await api("/auth/verify/resend", { method: "POST" });
      setSent(true);
      toast.success("Confirmation link sent");
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  return (
    <div className="mb-6 flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm sm:flex-row sm:items-center">
      <MailWarning className="hidden size-4 shrink-0 text-warning sm:block" aria-hidden="true" />
      <p className="flex-1">Confirm <strong>{user.email}</strong> so you can recover your account. Check your inbox for the link.</p>
      <Button size="sm" variant="secondary" onClick={resend} disabled={sent}>{sent ? "Sent" : "Resend link"}</Button>
    </div>
  );
}

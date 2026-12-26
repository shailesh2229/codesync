"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { PasswordField } from "@/components/auth/password-field";
import { Spinner } from "@/components/app/spinner";
import { useAuth } from "@/lib/auth";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

/** Turns a guest (demo or invite) into a regular account without losing their rooms. */
export function UpgradeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, setUser } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && user) setName(user.displayName);
  }, [open, user]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: User }>("/auth/upgrade", { method: "POST", body: { displayName: name, email, password } });
      setUser(res.user);
      onOpenChange(false);
      toast.success("Account created. Your rooms are saved; check your email to confirm the address.");
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>Save your work</DialogTitle>
            <DialogDescription>
              Guest sessions are deleted when they expire. Create an account to keep the rooms you own and come back later.
            </DialogDescription>
          </DialogHeader>
          <div className="my-5 grid gap-4">
            {error && !Object.keys(error.fields).length && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
            <Field label="Display name" value={name} onChange={(e) => setName(e.target.value)} error={error?.fields.displayName} maxLength={40} autoComplete="name" />
            <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error?.fields.email} autoComplete="email" autoFocus />
            <PasswordField label="Password" value={password} onChange={(e) => setPassword(e.target.value)} error={error?.fields.password} hint="At least 8 characters." autoComplete="new-password" />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Not now</Button>
            <Button type="submit" disabled={busy || !email || !password || !name.trim()}>{busy ? <Spinner label="Saving" /> : "Create account"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

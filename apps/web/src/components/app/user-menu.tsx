"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutGrid, LogOut, MonitorX, Save, UserPen } from "lucide-react";
import { toast } from "sonner";
import { colorFor } from "@codesync/shared";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { UserAvatar } from "@/components/app/user-avatar";
import { useAuth } from "@/lib/auth";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";
import { UpgradeDialog } from "./upgrade-dialog";

export function UserMenu() {
  const { user, logout, setUser } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  if (!user) return null;

  const signOutEverywhere = async () => {
    try {
      const res = await api<{ sessions: number }>("/auth/logout-all", { method: "POST" });
      await logout();
      toast.success(`Signed out of ${res.sessions} ${res.sessions === 1 ? "session" : "sessions"}`);
      router.replace("/login");
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api<{ user: User }>("/auth/me", { method: "PATCH", body: { displayName: name } });
      setUser(res.user);
      setOpen(false);
      toast.success("Display name updated");
    } catch (err) {
      setError((err as ApiError).fields.displayName ?? (err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="rounded-full focus-visible:outline-2" aria-label="Account menu">
          <UserAvatar name={user.displayName} color={colorFor(user.id)} size="sm" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            <p className="truncate text-sm font-medium">{user.displayName}</p>
            <p className="truncate text-xs text-muted-foreground">{user.isGuest ? "Guest session" : user.email}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {user.isGuest && (
            <DropdownMenuItem onSelect={() => setUpgrade(true)} className="text-brand focus:text-brand"><Save /> Save your work</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => router.push("/dashboard")}><LayoutGrid /> Your rooms</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setName(user.displayName); setError(undefined); setOpen(true); }}><UserPen /> Edit display name</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={async () => { await logout(); router.replace(user.isGuest ? "/" : "/login"); }}><LogOut /> {user.isGuest ? "Leave guest session" : "Sign out"}</DropdownMenuItem>
          {!user.isGuest && <DropdownMenuItem onSelect={signOutEverywhere}><MonitorX /> Sign out everywhere</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <UpgradeDialog open={upgrade} onOpenChange={setUpgrade} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={save}>
            <DialogHeader>
              <DialogTitle>Display name</DialogTitle>
              <DialogDescription>Collaborators see this next to your cursor and messages.</DialogDescription>
            </DialogHeader>
            <Field className="my-5" label="Name" value={name} onChange={(e) => setName(e.target.value)} error={error} autoFocus maxLength={40} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || !name.trim()}>Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

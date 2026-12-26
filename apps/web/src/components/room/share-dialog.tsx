"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Globe, Link2, Lock } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { timeAgo, timeUntil } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWorkspace } from "./context";
import { cn } from "@/lib/utils";

interface Invite { id: string; role: "editor" | "viewer"; expiresAt: string; maxRedemptions: number; redemptions: number; revokedAt: string | null; createdAt: string; active: boolean }

export function ShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { detail } = useWorkspace();
  const isOwner = detail.role === "owner";
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [hours, setHours] = useState("72");
  const [uses, setUses] = useState("5");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState<Invite[]>([]);
  const roomUrl = typeof window !== "undefined" ? `${window.location.origin}/room/${detail.room.id}` : "";

  const load = useCallback(async () => {
    if (!isOwner) return;
    try { setInvites((await api<{ invites: Invite[] }>(`/rooms/${detail.room.id}/invites`)).invites); } catch { /* ignore */ }
  }, [isOwner, detail.room.id]);

  useEffect(() => { if (open) { setLink(null); void load(); } }, [open, load]);

  const create = async () => {
    setBusy(true);
    try {
      const res = await api<{ token: string }>(`/rooms/${detail.room.id}/invites`, {
        method: "POST", body: { role, expiresInHours: Number(hours), maxRedemptions: Number(uses) },
      });
      // The token travels in the URL fragment, so it never reaches server logs or Referer headers.
      setLink(`${window.location.origin}/join#${res.token}`);
      await load();
    } catch (e) { toast.error((e as ApiError).message); }
    finally { setBusy(false); }
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success("Link copied");
    setTimeout(() => setCopied(false), 1500);
  };

  const revoke = async (id: string) => {
    try { await api(`/rooms/${detail.room.id}/invites/${id}`, { method: "DELETE" }); await load(); toast.success("Invite revoked"); }
    catch (e) { toast.error((e as ApiError).message); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Share “{detail.room.name}”</DialogTitle>
          <DialogDescription>
            {detail.room.visibility === "public"
              ? "This room is public: anyone signed in with the room link can read it. Invite links give editing rights."
              : "This room is private. Only people with an invite link can join."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2 pl-3 text-sm">
          {detail.room.visibility === "public" ? <Globe className="size-4 text-success" /> : <Lock className="size-4 text-muted-foreground" />}
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{roomUrl}</span>
          <Button size="sm" variant="ghost" onClick={() => copy(roomUrl)}><Copy /> Room link</Button>
        </div>

        {isOwner ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Access</Label>
                <Select value={role} onValueChange={(v) => setRole(v as "editor" | "viewer")}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="editor">Can edit</SelectItem><SelectItem value="viewer">Can view</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Expires</Label>
                <Select value={hours} onValueChange={setHours}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">1 hour</SelectItem><SelectItem value="24">1 day</SelectItem><SelectItem value="72">3 days</SelectItem><SelectItem value="168">7 days</SelectItem><SelectItem value="720">30 days</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Uses</Label>
                <Select value={uses} onValueChange={setUses}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>{["1", "5", "10", "25", "100"].map((u) => <SelectItem key={u} value={u}>{u === "1" ? "Single use" : `${u} people`}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            {link ? (
              <div className="flex items-center gap-2 rounded-lg border border-brand/30 bg-brand-soft p-2 pl-3">
                <Link2 className="size-4 shrink-0 text-brand" />
                <code className="min-w-0 flex-1 truncate font-mono text-xs" data-testid="invite-link">{link}</code>
                <Button size="sm" onClick={() => copy(link)}>{copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}</Button>
              </div>
            ) : (
              <Button onClick={create} disabled={busy} className="w-full" data-testid="create-invite"><Link2 /> Create invite link</Button>
            )}

            {invites.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Invite links</h3>
                <ul className="max-h-48 divide-y divide-white/[0.05] overflow-y-auto rounded-lg border border-white/[0.06]">
                  {invites.map((i) => (
                    <li key={i.id} className={cn("flex items-center gap-3 px-3 py-2 text-xs", !i.active && "opacity-50")}>
                      <span className="w-14 capitalize">{i.role}</span>
                      <span className="flex-1 text-muted-foreground">
                        {i.redemptions}/{i.maxRedemptions} used · {i.revokedAt ? "revoked" : new Date(i.expiresAt) < new Date() ? "expired" : `expires ${timeUntil(i.expiresAt)}`} · created {timeAgo(i.createdAt)}
                      </span>
                      {i.active && <Button size="xs" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => revoke(i.id)}>Revoke</Button>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only the owner, {detail.room.ownerName}, can create invite links.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

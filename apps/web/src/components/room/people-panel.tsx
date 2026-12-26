"use client";

import { toast } from "sonner";
import { MoreHorizontal, UserPlus, LocateFixed } from "lucide-react";
import type { Role } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/app/user-avatar";
import { useWorkspace } from "./context";
import { followStore } from "@/lib/editor-settings";

const ROLE_HELP: Record<Role, string> = {
  owner: "Manages the room",
  editor: "Can edit and run code",
  viewer: "Can read and chat",
};

export function PeoplePanel() {
  const { client, detail, me, refreshDetail, openShare, openFile } = useWorkspace();
  const state = useStore(client.store);
  const online = new Set(state.online);
  const { userId: following } = useStore(followStore);
  const isOwner = detail.role === "owner";
  const members = [...detail.members].sort((a, b) => Number(online.has(b.userId)) - Number(online.has(a.userId)) || a.displayName.localeCompare(b.displayName));
  const whereIs = (userId: string) => Object.values(state.presence).find((p) => p.userId === userId && p.fileId);

  const setRole = async (userId: string, role: Role) => {
    try {
      await api(`/rooms/${detail.room.id}/members/${userId}`, { method: "PATCH", body: { role } });
      toast.success("Role updated");
      await refreshDetail();
    } catch (e) { toast.error((e as ApiError).message); }
  };
  const remove = async (userId: string, name: string) => {
    if (!confirm(`Remove ${name} from this room? They lose access right away.`)) return;
    try {
      await api(`/rooms/${detail.room.id}/members/${userId}`, { method: "DELETE" });
      toast.success(`${name} was removed`);
      await refreshDetail();
    } catch (e) { toast.error((e as ApiError).message); }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">{online.size} online · {detail.members.length} member{detail.members.length === 1 ? "" : "s"}</p>
        <ul className="space-y-0.5">
          {members.map((m) => {
            const where = whereIs(m.userId);
            const file = where && state.files.find((f) => f.id === where.fileId);
            const isMe = m.userId === me.id;
            return (
              <li key={m.userId} className="group flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/[0.03]">
                <UserAvatar name={m.displayName} color={m.color} online={online.has(m.userId)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{m.displayName}{isMe && <span className="font-normal text-muted-foreground"> (you)</span>}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    <span className="capitalize">{m.role}</span>
                    {file && !isMe ? <> · in {file.name}</> : <> · {ROLE_HELP[m.role]}</>}
                  </p>
                </div>
                {file && !isMe && (
                  <Button size="icon-xs" variant="ghost" onClick={() => openFile(file.id)} aria-label={`Go to ${m.displayName}'s file`} title="Go to their file">
                    <LocateFixed />
                  </Button>
                )}
                {online.has(m.userId) && !isMe && (
                  <Button size="xs" variant={following === m.userId ? "secondary" : "ghost"} className="h-6 px-2 text-xs"
                    onClick={() => followStore.set({ userId: following === m.userId ? null : m.userId })}
                    aria-pressed={following === m.userId} data-testid={`follow-${m.displayName}`}>
                    {following === m.userId ? "Following" : "Follow"}
                  </Button>
                )}
                {isOwner && !isMe && m.role !== "owner" && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon-xs" variant="ghost" aria-label={`Manage ${m.displayName}`}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuLabel>Role</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={m.role} onValueChange={(v) => setRole(m.userId, v as Role)}>
                        <DropdownMenuRadioItem value="editor">Editor <span className="ml-auto text-xs text-muted-foreground">edit, run</span></DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="viewer">Viewer <span className="ml-auto text-xs text-muted-foreground">read, chat</span></DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => remove(m.userId, m.displayName)}>Remove from room</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {isOwner && (
        <div className="border-t border-white/[0.06] p-3">
          <Button variant="secondary" className="w-full" onClick={openShare}><UserPlus /> Invite people</Button>
        </div>
      )}
    </div>
  );
}

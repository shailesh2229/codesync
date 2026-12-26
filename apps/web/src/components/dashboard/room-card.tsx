"use client";

import Link from "next/link";
import { useState } from "react";
import { FileCode2, Globe, Lock, MoreHorizontal, Timer, Trash2, LogOut, Copy } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AvatarStack } from "@/components/app/user-avatar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { timeAgo, timeUntil } from "@/lib/format";
import type { RoomListItem } from "@/lib/types";

const ROLE_STYLE: Record<string, string> = {
  owner: "border-primary/30 bg-brand-soft text-brand",
  editor: "border-info/30 bg-info/10 text-info",
  viewer: "border-white/10 bg-white/[0.04] text-muted-foreground",
};

export function RoomCard({ room, onRemoved }: { room: RoomListItem; onRemoved: (id: string) => void }) {
  const { user } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const owner = room.role === "owner";

  const remove = async () => {
    try {
      if (owner) await api(`/rooms/${room.id}`, { method: "DELETE" });
      else await api(`/rooms/${room.id}/members/${user!.id}`, { method: "DELETE" });
      onRemoved(room.id);
      toast.success(owner ? `Deleted “${room.name}”` : `Left “${room.name}”`);
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  return (
    <div className="group relative flex flex-col rounded-2xl border border-white/[0.07] bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_18px_40px_-20px_rgba(0,0,0,0.7)] focus-within:border-white/20">
      <div className="mb-4 flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-gradient-to-br from-primary/30 to-info/10 font-mono text-sm font-semibold text-brand" aria-hidden="true">
          {room.name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <Link href={`/room/${room.id}`} className="block truncate font-semibold tracking-tight after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">
            {room.name}
          </Link>
          <p className="truncate text-xs text-muted-foreground">by {owner ? "you" : room.ownerName}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger className="relative z-10 -mr-1 rounded-md p-1 text-muted-foreground opacity-70 hover:bg-white/5 hover:text-foreground group-hover:opacity-100" aria-label={`Actions for ${room.name}`}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => { navigator.clipboard.writeText(`${location.origin}/room/${room.id}`); toast.success("Room link copied", { description: room.visibility === "private" ? "Only members can open it. Use Share to invite people." : undefined }); }}>
              <Copy /> Copy room link
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
              {owner ? <><Trash2 /> Delete room</> : <><LogOut /> Leave room</>}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={ROLE_STYLE[room.role]}>{room.role}</Badge>
        <Badge variant="outline" className="border-white/10 text-muted-foreground">
          {room.visibility === "private" ? <Lock className="size-3" /> : <Globe className="size-3" />} {room.visibility}
        </Badge>
        {room.interview && (
          <Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning"><Timer className="size-3" /> interview {room.interview}</Badge>
        )}
        {room.expiresAt && (
          <Badge variant="outline" className="border-white/10 text-muted-foreground">{room.demo ? "demo" : "temporary"} · ends {timeUntil(room.expiresAt)}</Badge>
        )}
      </div>
      <div className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <AvatarStack people={room.people} size="xs" max={4} />
          <span className="inline-flex items-center gap-1"><FileCode2 className="size-3.5" aria-hidden="true" />{room.fileCount} file{room.fileCount === 1 ? "" : "s"}</span>
        </div>
        <span>Opened {timeAgo(room.lastOpenedAt)}</span>
      </div>

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{owner ? `Delete “${room.name}”?` : `Leave “${room.name}”?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {owner ? "All files, history, chat and runs in this room will be permanently deleted for everyone." : "You will need a new invite link to come back."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive text-white hover:bg-destructive/90">{owner ? "Delete room" : "Leave"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

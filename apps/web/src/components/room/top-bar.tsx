"use client";

import { GithubIcon as Github } from "@/components/app/github-icon";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import {
  ChevronDown, Download, FlaskConical, Globe, Lock, MoreHorizontal, PanelLeft, Play, Settings2, Share2, Square, UserPlus, LogOut, History, Radio,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LogoMark } from "@/components/app/logo";
import { UserAvatar } from "@/components/app/user-avatar";
import { UserMenu } from "@/components/app/user-menu";
import { Spinner } from "@/components/app/spinner";
import { useStore } from "@/lib/collab/hooks";
import { api, apiUrl, ApiError } from "@/lib/api";
import { modKey } from "@/lib/format";
import { useWorkspace } from "./context";
import { ConnectionPill } from "./connection-pill";
import { InterviewClock } from "./interview-clock";
import { CallButton } from "./call";
import { DemoControls } from "./demo-controls";
import { PlaybackDialog } from "./playback-dialog";
import { useRouter } from "next/navigation";

export function TopBar({ explorerOpen, onToggleExplorer }: { explorerOpen: boolean; onToggleExplorer: () => void }) {
  const { client, detail, refreshDetail, run, running, activeFile, openShare, openImport, me, setSideTab } = useWorkspace();
  const state = useStore(client.store);
  const router = useRouter();
  const role = state.role ?? detail.role;
  const isOwner = role === "owner";
  const canEdit = role !== "viewer";
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(detail.room.name);
  const [playback, setPlayback] = useState(false);
  const latest = state.runs[0];
  const activeRun = latest && (latest.status === "queued" || latest.status === "running") && latest.requesterId === me.id ? latest : null;
  const hasTests = Boolean(state.interview?.testCases.length);
  // During an interview with tests, testing the solution is the main action.
  const testsFirst = hasTests && state.interview?.status !== "ended";

  const rename = async () => {
    setEditing(false);
    const next = name.trim();
    if (!next || next === detail.room.name) return setName(detail.room.name);
    try {
      await api(`/rooms/${detail.room.id}`, { method: "PATCH", body: { name: next } });
      await refreshDetail();
    } catch (e) {
      toast.error((e as ApiError).message);
      setName(detail.room.name);
    }
  };

  const toggleVisibility = async () => {
    const visibility = detail.room.visibility === "private" ? "public" : "private";
    try {
      await api(`/rooms/${detail.room.id}`, { method: "PATCH", body: { visibility } });
      await refreshDetail();
      toast.success(visibility === "public" ? "Anyone signed in with the link can now view this room" : "Only invited members can open this room now");
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const toggleRecording = async () => {
    const recordPlayback = !detail.room.recordPlayback;
    try {
      await api(`/rooms/${detail.room.id}/settings`, { method: "PATCH", body: { recordPlayback } });
      await refreshDetail();
      toast.success(recordPlayback ? "Playback recording is on" : "Playback recording is off", {
        description: recordPlayback ? "Everyone in the room sees a notice." : "Edit history is compacted as usual from now on.",
      });
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const leave = async () => {
    try {
      await api(`/rooms/${detail.room.id}/members/${me.id}`, { method: "DELETE" });
      router.replace("/dashboard");
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const onlineMembers = state.members.filter((m) => state.online.includes(m.userId));
  const fileOf = (userId: string) => {
    const p = Object.values(state.presence).find((x) => x.userId === userId);
    return p?.fileId ? state.files.find((f) => f.id === p.fileId)?.name : undefined;
  };

  return (
    // Phones get two rows (identity, then actions) so the badges, clock and call controls never overlap.
    <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-white/[0.06] bg-panel px-2 py-1.5 sm:h-12 sm:flex-nowrap sm:px-3 sm:py-0">
      <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-auto">
      <Tooltip>
        <TooltipTrigger asChild>
          <Link href="/dashboard" className="rounded-md p-1 hover:bg-white/5" aria-label="Back to your rooms"><LogoMark className="size-6" /></Link>
        </TooltipTrigger>
        <TooltipContent>Your rooms</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" className="hidden size-8 text-muted-foreground sm:inline-flex" onClick={onToggleExplorer} aria-pressed={explorerOpen} aria-label="Toggle file explorer">
            <PanelLeft className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Files <kbd className="ml-1 opacity-70">{modKey()} B</kbd></TooltipContent>
      </Tooltip>

      <div className="flex min-w-0 items-center gap-2">
        {editing ? (
          <input
            autoFocus
            aria-label="Room name"
            className="h-8 w-48 rounded-md border border-input bg-surface-2 px-2 text-sm font-semibold outline-none focus:border-ring"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setName(detail.room.name); setEditing(false); } }}
          />
        ) : (
          <button
            type="button"
            disabled={!isOwner}
            onClick={() => setEditing(true)}
            className="truncate rounded-md px-1.5 py-1 text-sm font-semibold enabled:hover:bg-white/5"
            title={isOwner ? "Rename room" : detail.room.name}
          >
            {detail.room.name}
          </button>
        )}
        <span className="hidden items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-[11px] text-muted-foreground sm:inline-flex">
          {detail.room.visibility === "private" ? <Lock className="size-3" /> : <Globe className="size-3" />}
          {detail.room.visibility}
        </span>
        {!isOwner && <span className="hidden rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[11px] capitalize text-muted-foreground md:inline">{role}</span>}
        <DemoControls />
      </div>
      </div>

      <div className="flex w-full items-center justify-end gap-1.5 sm:ml-auto sm:w-auto sm:gap-2">
        <div className="mr-auto sm:mr-0"><InterviewClock /></div>
        <div className="hidden sm:block"><ConnectionPill /></div>

        <div className="hidden items-center -space-x-1.5 lg:flex" aria-label={`${onlineMembers.length} online`}>
          {onlineMembers.slice(0, 5).map((m) => (
            <Tooltip key={m.userId}>
              <TooltipTrigger asChild>
                <button type="button" onClick={() => setSideTab("people")} className="rounded-full">
                  <UserAvatar name={m.displayName} color={m.color} size="sm" ring />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {m.displayName}{m.userId === me.id ? " (you)" : ""}
                {fileOf(m.userId) && <span className="text-muted-foreground"> · in {fileOf(m.userId)}</span>}
              </TooltipContent>
            </Tooltip>
          ))}
        </div>

        <CallButton />

        {isOwner ? (
          <Button size="sm" variant="secondary" className="h-8" onClick={openShare}><Share2 className="size-3.5" /> <span className="hidden md:inline">Share</span></Button>
        ) : null}

        <div className="flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              {activeRun ? (
                <Button size="sm" variant="secondary" className="h-8 rounded-r-none" onClick={() => api(`/runs/${activeRun.id}`, { method: "DELETE" }).catch((e: ApiError) => toast.error(e.message))}>
                  <Square className="size-3 fill-current" /> Stop
                </Button>
              ) : (
                <Button size="sm" className="h-8 rounded-r-none" onClick={() => run(testsFirst)} disabled={running || !activeFile || !canEdit && role === "viewer"} data-testid="run-button">
                  {running ? <Spinner /> : testsFirst ? <FlaskConical className="size-3.5" /> : <Play className="size-3.5 fill-current" />}
                  {testsFirst ? "Run tests" : "Run"}
                </Button>
              )}
            </TooltipTrigger>
            <TooltipContent>
              {role === "viewer" ? "Viewers cannot run code"
                : testsFirst ? <>Run the interview tests on {activeFile?.name ?? "your file"} <kbd className="ml-1 opacity-70">{modKey()} ⇧ ↵</kbd></>
                : <>Run {activeFile?.name ?? "file"} <kbd className="ml-1 opacity-70">{modKey()} ↵</kbd></>}
            </TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="h-8 rounded-l-none border-l border-black/20 px-1.5" disabled={role === "viewer"} aria-label="More run options"><ChevronDown className="size-3.5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => run(false)}><Play /> Run file <span className="ml-auto text-xs text-muted-foreground">{modKey()}↵</span></DropdownMenuItem>
              <DropdownMenuItem disabled={!hasTests} onSelect={() => run(true)}><FlaskConical /> Run tests <span className="ml-auto text-xs text-muted-foreground">{modKey()}⇧↵</span></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-8" aria-label="Room actions"><MoreHorizontal className="size-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Room</DropdownMenuLabel>
            {isOwner && <DropdownMenuItem onSelect={openShare}><UserPlus /> Invite people</DropdownMenuItem>}
            <DropdownMenuItem asChild><a href={apiUrl(`/rooms/${detail.room.id}/export.zip`)} download><Download /> Download project ZIP</a></DropdownMenuItem>
            {canEdit && <DropdownMenuItem onSelect={openImport}><Github /> Import from GitHub</DropdownMenuItem>}
            <DropdownMenuItem disabled={!activeFile} onSelect={() => setPlayback(true)}><History /> Replay {activeFile?.name ?? "file"}</DropdownMenuItem>
            {isOwner && (
              <DropdownMenuItem onSelect={toggleRecording}>
                <Radio /> {detail.room.recordPlayback ? "Turn off playback recording" : "Turn on playback recording"}
              </DropdownMenuItem>
            )}
            {isOwner && (
              <DropdownMenuItem onSelect={toggleVisibility}>
                <Settings2 /> Make {detail.room.visibility === "private" ? "public" : "private"}
              </DropdownMenuItem>
            )}
            {!isOwner && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={leave}><LogOut /> Leave room</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <UserMenu />
      </div>
      <PlaybackDialog fileId={activeFile?.id ?? null} open={playback} onOpenChange={setPlayback} />
    </header>
  );
}

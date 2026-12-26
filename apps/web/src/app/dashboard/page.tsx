"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderOpen, Plus, Search } from "lucide-react";
import { Logo } from "@/components/app/logo";
import { UserMenu } from "@/components/app/user-menu";
import { FullPageSpinner } from "@/components/app/spinner";
import { CreateRoomDialog } from "@/components/dashboard/create-room-dialog";
import { JoinByLink } from "@/components/dashboard/join-by-link";
import { RoomCard } from "@/components/dashboard/room-card";
import { AccountBanner } from "@/components/dashboard/account-banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useRequireAuth } from "@/lib/use-require-auth";
import { api, ApiError } from "@/lib/api";
import type { RoomListItem } from "@/lib/types";

export default function DashboardPage() {
  const { user, loading } = useRequireAuth();
  const [rooms, setRooms] = useState<RoomListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "owned" | "shared">("all");

  const load = useCallback(async () => {
    try {
      const res = await api<{ rooms: RoomListItem[] }>("/rooms");
      setRooms(res.rooms);
      setError(null);
    } catch (e) {
      setError((e as ApiError).message);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rooms ?? []).filter((r) => (filter === "all" || (filter === "owned" ? r.role === "owner" : r.role !== "owner")) && (!q || r.name.toLowerCase().includes(q)));
  }, [rooms, query, filter]);

  if (loading || !user) return <FullPageSpinner />;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5">
          <Logo href="/dashboard" />
          <div className="ml-auto flex items-center gap-3"><UserMenu /></div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10">
        <div className="mb-8 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{greeting},</p>
            <h1 className="text-3xl font-semibold tracking-tight">{user.displayName}</h1>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <JoinByLink />
            <CreateRoomDialog autoOpen />
          </div>
        </div>

        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-surface p-0.5" role="tablist" aria-label="Filter rooms">
            {(["all", "owned", "shared"] as const).map((f) => (
              <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`rounded-md px-3 py-1.5 text-sm transition-colors ${filter === f ? "bg-secondary text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                {f === "shared" ? "Shared with me" : f === "owned" ? "Created by me" : "All rooms"}
              </button>
            ))}
          </div>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Search rooms" placeholder="Search rooms" className="h-9 bg-surface-2 pl-9" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>

        {user && <AccountBanner user={user} />}

        {error && (
          <div className="mb-6 flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
            {error}
            <Button size="sm" variant="ghost" onClick={load}>Retry</Button>
          </div>
        )}

        {rooms === null && !error ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}
          </div>
        ) : visible.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((r) => <RoomCard key={r.id} room={r} onRemoved={(id) => setRooms((rs) => rs?.filter((x) => x.id !== id) ?? null)} />)}
          </div>
        ) : rooms && rooms.length > 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No rooms match “{query}”.</p>
        ) : (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/12 px-6 py-20 text-center">
            <span className="mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-soft"><FolderOpen className="size-6 text-brand" /></span>
            <h2 className="text-lg font-semibold">No rooms yet</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">Create a room to start coding, or paste an invite link someone sent you.</p>
            <div className="mt-6"><CreateRoomDialog trigger={<Button><Plus /> Create your first room</Button>} /></div>
          </div>
        )}
      </main>
    </div>
  );
}

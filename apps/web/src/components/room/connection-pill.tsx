"use client";

import { useEffect, useState } from "react";
import { CloudOff, Check, Loader2, RefreshCw, Eye, AlertTriangle } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useStore } from "@/lib/collab/hooks";
import type { FileSession, FileSessionState } from "@/lib/collab/file-session";
import { Store } from "@/lib/collab/store";
import { useWorkspace } from "./context";
import { cn } from "@/lib/utils";

const EMPTY = new Store<FileSessionState>({ save: "saved", readOnly: false, generation: 0, pending: 0, lastSavedAt: null, error: null });

export function useActiveSession(): FileSession | null {
  const { client, activeFileId, activeFile } = useWorkspace();
  const [session, setSession] = useState<FileSession | null>(null);
  useEffect(() => {
    setSession(activeFileId && activeFile ? client.openFile(activeFile) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, activeFileId]);
  return session;
}

/** Text-labelled connection and save status (not color alone). */
export function ConnectionPill() {
  const { client } = useWorkspace();
  const room = useStore(client.store);
  const session = useActiveSession();
  const file = useStore(session?.store ?? EMPTY);

  let tone: "ok" | "saving" | "syncing" | "warn" | "bad" | "muted" = "ok";
  let label = "All changes saved";
  let detail = "Every change is saved to the server.";
  let Icon: React.ElementType = Check;

  if (room.conn === "reconnecting" || room.conn === "connecting") {
    tone = "warn";
    Icon = RefreshCw;
    label = room.attempt > 0 ? "Reconnecting" : "Connecting";
    detail = file.pending > 0 ? `${file.pending} change${file.pending === 1 ? "" : "s"} waiting. They're kept in this browser and will sync when you're back.` : "Trying to reach the server. You can keep typing.";
  } else if (room.conn === "offline") {
    tone = "bad";
    Icon = CloudOff;
    label = "Offline";
    detail = "Edits are kept in this browser and will sync when you reconnect.";
  } else if (file.readOnly && session) {
    tone = "muted";
    Icon = Eye;
    label = "View only";
    detail = "You can read and chat. Ask the owner for editor access to make changes.";
  } else if (file.save === "error") {
    tone = "bad";
    Icon = AlertTriangle;
    label = "Not saved";
    detail = file.error ?? "The server rejected a change.";
  } else if (file.save === "saving" || file.save === "loading") {
    const syncing = file.save === "loading" || file.pending > 1;
    tone = syncing ? "syncing" : "saving";
    Icon = Loader2;
    label = syncing ? "Syncing changes" : "Saving changes";
    detail = "Waiting for the server to confirm your latest changes.";
  }

  const styles = {
    ok: "border-success/25 bg-success/10 text-success",
    saving: "border-warning/30 bg-warning/10 text-warning",
    syncing: "border-info/30 bg-info/10 text-info",
    warn: "border-warning/30 bg-warning/10 text-warning",
    bad: "border-destructive/30 bg-destructive/10 text-destructive",
    muted: "border-white/10 bg-white/[0.04] text-muted-foreground",
  }[tone];

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => (room.conn === "reconnecting" || room.conn === "offline") && client.reconnectNow()}
          className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap", styles)}
          aria-live="polite"
          data-testid="save-status"
        >
          <Icon className={cn("size-3.5", (tone === "saving" || tone === "syncing" || (tone === "warn" && room.attempt > 0)) && "animate-spin")} aria-hidden="true" />
          {label}
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-64">{detail}{(room.conn === "reconnecting" || room.conn === "offline") && " Click to retry now."}</TooltipContent>
    </Tooltip>
  );
}

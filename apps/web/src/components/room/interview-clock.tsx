"use client";

import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { formatClock, remainingMs } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import { useWorkspace } from "./context";
import { cn } from "@/lib/utils";

export function useInterviewRemaining() {
  const { client } = useWorkspace();
  const { interview, clockOffset } = useStore(client.store);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (interview?.status !== "running") return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [interview?.status]);
  if (!interview) return null;
  // The server's clock is authoritative; correct for local clock skew.
  return remainingMs({ status: interview.status, durationMs: interview.durationMs, deadline: interview.deadline, remainingMs: interview.remainingMs }, now + clockOffset);
}

export function InterviewClock() {
  const { client, setSideTab } = useWorkspace();
  const { interview } = useStore(client.store);
  const left = useInterviewRemaining();
  if (!interview || interview.status === "ended" || left === null) return null;
  const low = interview.status === "running" && left < 5 * 60_000;
  return (
    <button
      type="button"
      onClick={() => setSideTab("interview")}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-mono text-xs font-semibold tabular-nums",
        interview.status === "paused" ? "border-white/10 bg-white/[0.04] text-muted-foreground" : low ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-warning/30 bg-warning/10 text-warning",
      )}
      aria-label={`Interview ${interview.status}, ${formatClock(left)} remaining`}
    >
      <Timer className="size-3.5" aria-hidden="true" />
      {interview.status === "draft" ? "Not started" : formatClock(left)}
      {interview.status === "paused" && <span className="font-sans font-medium">paused</span>}
    </button>
  );
}

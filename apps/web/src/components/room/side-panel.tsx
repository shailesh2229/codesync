"use client";

import { Bot, ClipboardList, History, MessageSquare, Users, X } from "lucide-react";
import { useStore } from "@/lib/collab/hooks";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWorkspace, type SideTab } from "./context";
import { ChatPanel } from "./chat-panel";
import { PeoplePanel } from "./people-panel";
import { InterviewPanel } from "./interview-panel";
import { HistoryPanel } from "./history-panel";
import { AiPanel } from "./ai-panel";

const TABS: { id: SideTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "chat", label: "Chat", icon: MessageSquare },
  { id: "people", label: "People", icon: Users },
  { id: "interview", label: "Interview", icon: ClipboardList },
  { id: "history", label: "History", icon: History },
  { id: "ai", label: "AI assistant", icon: Bot },
];

export function SidePanel({ rail = true }: { rail?: boolean }) {
  const { client, sideTab, setSideTab } = useWorkspace();
  const state = useStore(client.store);
  const current = TABS.find((t) => t.id === sideTab);
  const interviewLive = state.interview && state.interview.status !== "ended";

  return (
    <aside className="flex h-full min-w-0 bg-panel" aria-label="Room panel">
      {sideTab && current && (
        <div className={cn("flex min-w-0 flex-1 flex-col", rail && "border-r border-white/[0.06]")}>
          <header className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.06] pr-1.5 pl-4">
            <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{current.label}</h2>
            <button type="button" onClick={() => setSideTab(null)} className="rounded p-1 text-muted-foreground hover:bg-white/5 hover:text-foreground" aria-label="Close panel">
              <X className="size-3.5" />
            </button>
          </header>
          <div className="min-h-0 flex-1">
            {sideTab === "chat" && <ChatPanel />}
            {sideTab === "people" && <PeoplePanel />}
            {sideTab === "interview" && <InterviewPanel />}
            {sideTab === "history" && <HistoryPanel />}
            {sideTab === "ai" && <AiPanel />}
          </div>
        </div>
      )}
      {rail && <nav className="flex w-11 shrink-0 flex-col items-center gap-1 py-2" aria-label="Panels">
        {TABS.map((t) => {
          const active = sideTab === t.id;
          const badge = t.id === "chat" && state.unread > 0 ? state.unread : null;
          const dot = t.id === "interview" && interviewLive;
          return (
            <Tooltip key={t.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setSideTab(active ? null : t.id)}
                  aria-label={t.label}
                  aria-pressed={active}
                  data-testid={`side-${t.id}`}
                  className={cn(
                    "relative grid size-8 place-items-center rounded-lg transition-colors",
                    active ? "bg-brand-soft text-brand" : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
                  )}
                >
                  <t.icon className="size-4" />
                  {badge && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-white">{badge > 9 ? "9+" : badge}</span>
                  )}
                  {dot && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-success" aria-hidden="true" />}
                </button>
              </TooltipTrigger>
              <TooltipContent side="left">{t.label}</TooltipContent>
            </Tooltip>
          );
        })}
      </nav>}
    </aside>
  );
}

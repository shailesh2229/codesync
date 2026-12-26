"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowUp, RotateCw } from "lucide-react";
import { can } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import { clockTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/app/user-avatar";
import { useWorkspace } from "./context";
import type { PendingMessage } from "@/lib/collab/room-client";

export function ChatPanel() {
  const { client, me } = useWorkspace();
  const state = useStore(client.store);
  const [text, setText] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const colorOf = (id: string) => state.members.find((m) => m.userId === id)?.color ?? "#8b93a7";

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [state.messages.length]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const send = async (body = text, clientId?: string) => {
    const trimmed = body.trim();
    if (!trimmed) return;
    if (trimmed.length > 2000) return toast.error("Messages can be at most 2,000 characters");
    if (!clientId) setText("");
    stick.current = true;
    const err = await client.sendChat(trimmed, clientId);
    if (err) toast.error(err);
  };

  const older = async () => {
    const el = scroller.current;
    const before = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      await client.loadOlderMessages();
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - before; });
    } finally { setLoadingOlder(false); }
  };

  const canSend = can(state.role, "chat:send");
  const groups = groupMessages(state.messages);

  return (
    <div className="flex h-full flex-col">
      <div
        ref={scroller}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
        aria-live="polite"
        data-testid="chat-log"
      >
        {state.hasMoreMessages && (
          <div className="mb-3 text-center">
            <Button size="xs" variant="ghost" onClick={older} disabled={loadingOlder}>{loadingOlder ? "Loading…" : "Load earlier messages"}</Button>
          </div>
        )}
        {groups.length === 0 && (
          <div className="grid h-full place-items-center px-4 text-center">
            <div>
              <p className="text-sm font-medium">No messages yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Say hi, or ask someone to look at a line. Messages stay in the room for everyone who joins later.</p>
            </div>
          </div>
        )}
        <ol className="space-y-4">
          {groups.map((g) => {
            const mine = g.authorId === me.id;
            return (
              <li key={g.messages[0]!.id} className="flex gap-2.5">
                <UserAvatar name={g.authorName} color={colorOf(g.authorId)} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[13px] font-medium">{mine ? "You" : g.authorName}</span>
                    <time className="text-[11px] text-muted-foreground" dateTime={g.messages[0]!.createdAt}>{clockTime(g.messages[0]!.createdAt)}</time>
                  </div>
                  <div className="mt-0.5 space-y-1">
                    {g.messages.map((m) => (
                      <div key={m.id} className={cn("group text-[13.5px] leading-relaxed break-words whitespace-pre-wrap text-foreground/90", m.pending && "opacity-60")}>
                        {m.text}
                        {m.failed && (
                          <button type="button" onClick={() => send(m.text, m.clientId)} className="ml-2 inline-flex items-center gap-1 text-xs text-destructive hover:underline">
                            <RotateCw className="size-3" /> Not sent. Retry
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <form
        onSubmit={(e) => { e.preventDefault(); void send(); }}
        className="border-t border-white/[0.06] p-3"
      >
        <div className="flex items-end gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1.5 focus-within:border-brand/50 focus-within:ring-2 focus-within:ring-brand/15">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            rows={1}
            maxLength={2000}
            disabled={!canSend}
            placeholder={canSend ? "Message the room" : "You can't send messages here"}
            aria-label="Message"
            data-testid="chat-input"
            className="field-sizing-content max-h-32 min-h-8 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
          />
          <Button type="submit" size="icon-sm" disabled={!text.trim() || !canSend} aria-label="Send message"><ArrowUp /></Button>
        </div>
        <p className="mt-1.5 px-1 text-[11px] text-muted-foreground">Enter to send · Shift+Enter for a new line</p>
      </form>
    </div>
  );
}

function groupMessages(messages: PendingMessage[]) {
  const groups: { authorId: string; authorName: string; messages: PendingMessage[] }[] = [];
  for (const m of messages) {
    const last = groups.at(-1);
    const prev = last?.messages.at(-1);
    if (last && last.authorId === m.authorId && prev && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000) {
      last.messages.push(m);
    } else {
      groups.push({ authorId: m.authorId, authorName: m.authorName, messages: [m] });
    }
  }
  return groups;
}

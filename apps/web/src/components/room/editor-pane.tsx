"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Columns2, Eye, FilePlus2, X } from "lucide-react";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "./use-mobile";
import { buildPaths } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import type { FileSession, FileSessionState } from "@/lib/collab/file-session";
import { Store } from "@/lib/collab/store";
import { cn } from "@/lib/utils";
import { modKey } from "@/lib/format";
import { useWorkspace } from "./context";
import { FileIcon } from "./file-icon";
import { CodeEditor } from "./code-editor";
import { EditorMenu } from "./editor-menu";
import { followStore } from "@/lib/editor-settings";

export const cursorStore = new Store({ line: 1, column: 1, selected: 0 });

export function EditorPane() {
  const { client, tabs, activeFileId, activeFile, openFile, closeTab } = useWorkspace();
  const state = useStore(client.store);
  const paths = buildPaths(state.files);
  const [, force] = useState(0);
  const [splitId, setSplitId] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const files = state.files.filter((f) => f.kind === "file");
  const splitFile = splitId ? files.find((f) => f.id === splitId) ?? null : null;
  const toggleSplit = () => {
    if (splitId) return setSplitId(null);
    // Open the most recent other tab, or any other file.
    const other = [...tabs].reverse().find((id) => id !== activeFileId) ?? files.find((f) => f.id !== activeFileId)?.id ?? null;
    setSplitId(other);
  };

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-stretch overflow-x-auto border-b border-white/[0.06] bg-panel" role="tablist" aria-label="Open files">
        {tabs.map((id) => {
          const f = state.files.find((x) => x.id === id);
          if (!f) return null;
          const active = id === activeFileId;
          const peers = Object.values(state.presence).filter((p) => p.fileId === id && p.userId !== client.me.id);
          return (
            <div
              key={id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => openFile(id)}
              onAuxClick={(e) => e.button === 1 && closeTab(id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") openFile(id); }}
              className={cn(
                "group relative flex min-w-0 shrink-0 cursor-pointer items-center gap-2 border-r border-white/[0.05] pr-1.5 pl-3 text-[13px] transition-colors",
                active ? "bg-surface text-foreground" : "text-muted-foreground hover:bg-white/[0.03] hover:text-foreground",
              )}
            >
              {active && <span className="absolute inset-x-0 top-0 h-0.5 bg-brand" aria-hidden="true" />}
              <FileIcon name={f.name} kind="file" className="size-3.5 shrink-0" />
              <span className="max-w-40 truncate">{f.name}</span>
              {peers.length > 0 && (
                <span className="flex -space-x-1" aria-hidden="true">
                  {peers.slice(0, 3).map((p) => <span key={p.socketId} className="size-1.5 rounded-full" style={{ background: p.color }} />)}
                </span>
              )}
              <TabDirty session={client.getSession(id)} />
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); closeTab(id); force((n) => n + 1); }}
                className="rounded p-0.5 text-muted-foreground opacity-0 hover:bg-white/10 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 aria-selected:opacity-100"
                aria-label={`Close ${f.name}`}
              >
                <X className="size-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {activeFile ? (
        <>
          <div className="flex h-7 shrink-0 items-center gap-2 border-b border-white/[0.04] pr-1.5 pl-3 text-xs text-muted-foreground">
            <nav className="flex min-w-0 items-center gap-1" aria-label="File path">
              {(paths.get(activeFile.id) ?? activeFile.name).split("/").map((seg, i, arr) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight className="size-3 opacity-60" aria-hidden="true" />}
                  <span className={i === arr.length - 1 ? "text-foreground/85" : undefined}>{seg}</span>
                </span>
              ))}
            </nav>
            <span className="ml-auto flex items-center gap-2">
              <TypingIndicator fileId={activeFile.id} />
              <FollowBanner />
              {!isMobile && (
                <Button variant="ghost" size="icon-xs" className={splitId ? "text-brand" : "text-muted-foreground"} onClick={toggleSplit}
                  aria-pressed={Boolean(splitId)} aria-label={splitId ? "Close split editor" : "Split editor"} title={splitId ? "Close split" : "Split editor"} data-testid="split-editor">
                  <Columns2 />
                </Button>
              )}
              <EditorMenu />
            </span>
          </div>
          <div className="min-h-0 flex-1">
            {splitId && !isMobile ? (
              <ResizablePanelGroup orientation="horizontal" id="editor-split">
                <ResizablePanel id="left" minSize={240}>
                  <CodeEditor file={activeFile} onCursor={(c) => cursorStore.set(c)} />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="right" minSize={240}>
                  <div className="flex h-full flex-col border-l border-white/[0.06]">
                    <div className="flex h-8 shrink-0 items-center gap-2 border-b border-white/[0.05] bg-panel px-2 text-xs">
                      <label className="sr-only" htmlFor="split-file">File in split editor</label>
                      <select id="split-file" value={splitId} onChange={(e) => setSplitId(e.target.value)}
                        className="h-6 min-w-0 flex-1 rounded border border-white/10 bg-surface-2 px-1.5 text-xs text-foreground">
                        {files.map((f) => <option key={f.id} value={f.id}>{paths.get(f.id) ?? f.name}</option>)}
                      </select>
                      <Button variant="ghost" size="icon-xs" onClick={() => setSplitId(null)} aria-label="Close split editor"><X /></Button>
                    </div>
                    <div className="min-h-0 flex-1">
                      {splitFile && splitFile.id !== activeFile.id ? (
                        <CodeEditor key={splitFile.id} file={splitFile} onCursor={() => {}} secondary />
                      ) : (
                        <p className="grid h-full place-items-center px-6 text-center text-xs text-muted-foreground">This file is open on the left. Pick another file to compare side by side.</p>
                      )}
                    </div>
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              <CodeEditor file={activeFile} onCursor={(c) => cursorStore.set(c)} />
            )}
          </div>
        </>
      ) : (
        <EmptyEditor />
      )}
    </div>
  );
}

/** "Ada is typing…" for collaborators in this file. */
function TypingIndicator({ fileId }: { fileId: string }) {
  const { client } = useWorkspace();
  const state = useStore(client.store);
  const names = [...new Set(Object.values(state.presence).filter((p) => p.fileId === fileId && p.typing && p.userId !== client.me.id).map((p) => p.displayName))];
  if (!names.length) return null;
  const text = names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : `${names.length} people are typing`;
  return (
    <span className="flex items-center gap-1.5 truncate text-foreground/70" aria-live="polite" data-testid="typing-indicator">
      <span className="flex gap-0.5" aria-hidden="true">
        {[0, 1, 2].map((i) => <span key={i} className="size-1 animate-bounce rounded-full bg-current" style={{ animationDelay: `${i * 120}ms` }} />)}
      </span>
      {text}
    </span>
  );
}

/** Shown while following someone; follow ends when you click or type in the editor. */
function FollowBanner() {
  const { client, activeFileId, openFile } = useWorkspace();
  const state = useStore(client.store);
  const { userId } = useStore(followStore);
  const p = userId ? Object.values(state.presence).find((x) => x.userId === userId) : undefined;
  const fileId = p?.fileId;
  // Jump to whichever file they're in.
  useEffect(() => {
    if (userId && fileId && fileId !== activeFileId && state.files.some((f) => f.id === fileId)) openFile(fileId);
  }, [userId, fileId, activeFileId, openFile, state.files]);
  useEffect(() => {
    // They left: stop following.
    if (userId && !state.online.includes(userId)) followStore.set({ userId: null });
  }, [userId, state.online]);
  if (!userId) return null;
  return (
    <span className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] text-foreground" style={{ borderColor: p?.color ?? "var(--brand)" }} data-testid="follow-banner">
      <Eye className="size-3" aria-hidden="true" /> Following {p?.displayName ?? "…"}
      <button type="button" onClick={() => followStore.set({ userId: null })} className="rounded-full hover:text-brand" aria-label="Stop following"><X className="size-3" /></button>
    </span>
  );
}

const EMPTY = new Store<FileSessionState>({ save: "saved", readOnly: false, generation: 0, pending: 0, lastSavedAt: null, error: null });

function TabDirty({ session }: { session?: FileSession }) {
  const s = useStore(session?.store ?? EMPTY);
  if (!session || s.pending === 0) return null;
  return <span className="size-1.5 rounded-full bg-foreground/60" title="Saving…" aria-label="Unsaved changes" />;
}

function EmptyEditor() {
  const { client } = useWorkspace();
  const state = useStore(client.store);
  const k = modKey();
  return (
    <div className="grid flex-1 place-items-center p-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-brand-soft"><FilePlus2 className="size-5 text-brand" /></span>
        <h2 className="font-semibold">{state.files.some((f) => f.kind === "file") ? "Open a file to start" : "This room has no files yet"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Pick a file from the explorer. Everyone in the room sees changes as you type.</p>
        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-left text-xs text-muted-foreground">
          {[[`${k} ↵`, "Run the open file"], [`${k} ⇧ ↵`, "Run tests"], [`${k} B`, "Toggle files"], [`${k} J`, "Toggle output"], [`${k} Z`, "Undo your own edits"]].map(([key, label]) => (
            <div key={key} className="contents"><dt><kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono">{key}</kbd></dt><dd className="self-center">{label}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}

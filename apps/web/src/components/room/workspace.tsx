"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type * as M from "monaco-editor";
import { ClipboardList, DoorOpen, FolderTree, History, Lock, MessageSquare, Trash2, Users } from "lucide-react";
import { can, isRunnable } from "@codesync/shared";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import type { PanelImperativeHandle } from "react-resizable-panels";
import { Button } from "@/components/ui/button";
import { FullPageSpinner } from "@/components/app/spinner";
import { RoomClient } from "@/lib/collab/room-client";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { runInSandbox, cancelSandbox } from "@/lib/sandbox";
import type { RoomDetail, User } from "@/lib/types";
import { WorkspaceContext, useWorkspace, type SideTab, type WorkspaceApi } from "./context";
import { TopBar } from "./top-bar";
import { FileTree } from "./file-tree";
import { EditorPane } from "./editor-pane";
import { OutputPanel } from "./output-panel";
import { SidePanel } from "./side-panel";
import { StatusBar } from "./status-bar";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { ShareDialog } from "./share-dialog";
import { ImportDialog } from "./import-dialog";
import { CallProvider } from "./call";
import { useIsMobile } from "./use-mobile";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

const PREFERRED = ["solution.js", "solution.py", "main.js", "main.py", "index.js", "app.js"];

export function Workspace({ roomId, me }: { roomId: string; me: User }) {
  const router = useRouter();
  const [client] = useState(() => new RoomClient(roomId, me));
  const state = useStore(client.store);
  const [detail, setDetail] = useState<RoomDetail | null>(null);
  const [detailError, setDetailError] = useState<ApiError | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [sideTab, setSideTabState] = useState<SideTab | null>("chat");
  const [outputOpen, setOutputOpenState] = useState(false);
  const [running, setRunning] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [explorerOpen, setExplorerOpen] = useState(true);
  const editorRef = useRef<M.editor.IStandaloneCodeEditor | null>(null);
  const explorerRef = useRef<PanelImperativeHandle | null>(null);
  const [zen, setZenState] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const sideRef = useRef<PanelImperativeHandle | null>(null);
  const outputRef = useRef<PanelImperativeHandle | null>(null);
  const isMobile = useIsMobile();
  const autoOpened = useRef(false);

  useEffect(() => {
    client.connect();
    return () => client.destroy();
  }, [client]);

  const refreshDetail = useCallback(async () => {
    try {
      setDetail(await api<RoomDetail>(`/rooms/${roomId}`));
    } catch (e) {
      setDetailError(e as ApiError);
    }
  }, [roomId]);

  useEffect(() => {
    void refreshDetail();
    const off1 = client.events.on("members:changed", () => void refreshDetail());
    const off2 = client.events.on("room:updated", () => void refreshDetail());
    return () => { off1(); off2(); };
  }, [client, refreshDetail]);

  useEffect(() => {
    if (state.role && detail && detail.role !== state.role) void refreshDetail();
  }, [state.role, detail, refreshDetail]);

  // Restore open tabs for this room.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(`cs:tabs:${roomId}`) ?? "null") as { tabs: string[]; active: string | null } | null;
      if (saved?.tabs?.length) {
        setTabs(saved.tabs);
        setActiveFileId(saved.active);
        autoOpened.current = true;
      }
    } catch { /* ignore */ }
  }, [roomId]);

  useEffect(() => {
    sessionStorage.setItem(`cs:tabs:${roomId}`, JSON.stringify({ tabs, active: activeFileId }));
  }, [roomId, tabs, activeFileId]);

  // Drop tabs whose files were deleted; open a sensible first file.
  useEffect(() => {
    if (state.conn !== "connected") return;
    const ids = new Set(state.files.filter((f) => f.kind === "file").map((f) => f.id));
    setTabs((t) => {
      const next = t.filter((id) => ids.has(id));
      return next.length === t.length ? t : next;
    });
    setActiveFileId((a) => (a && ids.has(a) ? a : null));
    if (!autoOpened.current) {
      autoOpened.current = true;
      const files = state.files.filter((f) => f.kind === "file");
      const first = PREFERRED.map((n) => files.find((f) => f.name === n)).find(Boolean) ?? files[0];
      if (first) {
        setTabs([first.id]);
        setActiveFileId(first.id);
      }
    }
  }, [state.files, state.conn]);

  useEffect(() => {
    if (activeFileId === null && tabs.length) setActiveFileId(tabs[tabs.length - 1]!);
  }, [activeFileId, tabs]);

  const openFile = useCallback((id: string) => {
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActiveFileId(id);
  }, []);

  const closeTab = useCallback((id: string) => {
    const session = client.getSession(id);
    if (session?.hasUnsaved()) toast.info("Still saving that file in the background");
    setTabs((t) => {
      const idx = t.indexOf(id);
      const next = t.filter((x) => x !== id);
      setActiveFileId((a) => (a === id ? next[Math.min(idx, next.length - 1)] ?? null : a));
      return next;
    });
  }, [client]);

  const setSideTab = useCallback((t: SideTab | null) => {
    setSideTabState(t);
    if (t) sideRef.current?.expand();
    else sideRef.current?.collapse();
  }, []);

  const setOutputOpen = useCallback((open: boolean) => {
    setOutputOpenState(open);
    if (open) outputRef.current?.expand();
    else outputRef.current?.collapse();
  }, []);

  useEffect(() => {
    client.setChatVisible(sideTab === "chat");
  }, [client, sideTab]);

  const activeFile = useMemo(() => state.files.find((f) => f.id === activeFileId) ?? null, [state.files, activeFileId]);

  const run = useCallback(async (withTests = false) => {
    if (!activeFile) return;
    if (!isRunnable(activeFile.name)) {
      toast.error("Only JavaScript and Python files can run", { description: "Other languages get syntax highlighting. The runner executes one .js, .mjs or .py file at a time." });
      return;
    }
    setRunning(true);
    setOutputOpen(true);
    // On phones the side panel is a drawer covering the output: close it so results are visible.
    if (isMobile) setSideTab(null);
    try {
      // Give pending keystrokes a moment to reach the server so the frozen revision includes them.
      await new Promise((r) => setTimeout(r, 120));
      const { run } = await api<{ run: import("@codesync/shared").RunResult }>("/runs", {
        method: "POST",
        body: { roomId, fileId: activeFile.id, withTests, socketId: client.socket?.id },
      });
      client.upsertRun(run);
    } catch (e) {
      toast.error((e as ApiError).message);
    } finally {
      setRunning(false);
    }
  }, [activeFile, client, roomId, setOutputOpen, isMobile, setSideTab]);

  // Candidates start on the problem statement, not the chat, whenever an interview is active.
  const openedInterview = useRef<string | null>(null);
  const interviewId = state.interview && state.interview.status !== "ended" ? state.interview.id : null;
  const isHost = can(state.role ?? detail?.role ?? null, "interview:host");
  useEffect(() => {
    if (!interviewId || isHost || openedInterview.current === interviewId) return;
    openedInterview.current = interviewId;
    setSideTab("interview");
  }, [interviewId, isHost, setSideTab]);

  // Execute jobs the server dispatches to this browser's sandbox.
  useEffect(() => {
    const off1 = client.events.on("run:execute", async (job) => {
      const result = await runInSandbox(job);
      client.reportRun(result);
    });
    const off2 = client.events.on("run:cancel", ({ runId }) => cancelSandbox(runId));
    return () => { off1(); off2(); };
  }, [client]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || !!target.closest(".monaco-editor"));
      if (!mod && e.key === "?" && !typing) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (!mod) return;
      if (e.key.toLowerCase() === "s" && !e.shiftKey) {
        e.preventDefault();
        toast.success("Everything saves automatically", { description: "Use History to name a version you can restore later.", id: "autosave" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        void run(e.shiftKey);
      } else if (e.key.toLowerCase() === "b" && !e.shiftKey) {
        e.preventDefault();
        setExplorerOpen((o) => {
          if (o) explorerRef.current?.collapse(); else explorerRef.current?.expand();
          return !o;
        });
      } else if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOutputOpen(!outputOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, outputOpen, setOutputOpen]);

  // Warn before leaving with edits that have not been acknowledged.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (client.anyUnsaved()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [client]);

  useEffect(() => {
    if (state.conn === "unauthorized") {
      toast.error("Your session ended. Sign in again.");
      router.replace("/login");
    }
  }, [state.conn, router]);

  useEffect(() => {
    if (detail) document.title = `${detail.room.name} · CodeSync`;
  }, [detail]);

  if (detailError?.status === 404 && me.isGuest) {
    return <Gate demo icon={<Lock className="size-6 text-brand" />} title="This room is no longer available" body="Demo and guest rooms are deleted when they expire. Start a fresh demo to keep exploring." />;
  }
  if (detailError || state.conn === "denied") {
    return <Gate icon={<Lock className="size-6 text-brand" />} title="You don't have access to this room" body={state.error ?? detailError?.message ?? "Ask the owner for an invite link."} />;
  }
  if (state.conn === "removed") return <Gate icon={<DoorOpen className="size-6 text-brand" />} title="You were removed from this room" body="The owner removed your access. Ask them for a new invite link if this was a mistake." />;
  if (state.conn === "deleted" && detail?.room.demo) {
    return <Gate demo icon={<Trash2 className="size-6 text-brand" />} title="This demo has ended" body="Demo rooms are temporary and were deleted. Start a fresh one any time." />;
  }
  if (state.conn === "deleted") return <Gate icon={<Trash2 className="size-6 text-brand" />} title="This room was deleted" body="The owner deleted this room and all of its files." />;
  if (!detail || (state.conn === "connecting" && !state.role)) return <FullPageSpinner label="Joining room" />;

  const setZen = (on: boolean) => {
    setZenState(on);
    if (on) {
      explorerRef.current?.collapse();
      setSideTab(null);
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      explorerRef.current?.expand();
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    }
  };

  const ctx: WorkspaceApi = {
    client, me, detail, refreshDetail, tabs, activeFileId, activeFile, openFile, closeTab, sideTab, setSideTab,
    outputOpen, setOutputOpen, run, running, editorRef, openShare: () => setShareOpen(true), openImport: () => setImportOpen(true),
    zen, setZen, openShortcuts: () => setShortcutsOpen(true),
  };

  return (
    <WorkspaceContext.Provider value={ctx}>
      <CallProvider>
        <div className="flex h-dvh flex-col overflow-hidden bg-background">
          {zen && <ZenExit onExit={() => setZen(false)} />}
          {!zen && <TopBar
            explorerOpen={explorerOpen}
            onToggleExplorer={() => {
              if (isMobile) return setExplorerOpen((o) => !o);
              if (explorerOpen) explorerRef.current?.collapse(); else explorerRef.current?.expand();
              setExplorerOpen(!explorerOpen);
            }}
          />}
          <div className="min-h-0 flex-1">
            {isMobile ? (
              <MobileLayout explorerOpen={explorerOpen} setExplorerOpen={setExplorerOpen} />
            ) : (
              <ResizablePanelGroup orientation="horizontal" id={`ws-${roomId}`}>
                <ResizablePanel id="explorer" panelRef={explorerRef} defaultSize={248} minSize={180} maxSize={440} collapsible collapsedSize={0}
                  onResize={(size) => setExplorerOpen(size.inPixels > 0)}>
                  <FileTree />
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="main" minSize={360}>
                  <ResizablePanelGroup orientation="vertical" id={`ws-main-${roomId}`}>
                    <ResizablePanel id="editor" minSize={160}>
                      <EditorPane />
                    </ResizablePanel>
                    <ResizableHandle />
                    <ResizablePanel id="output" panelRef={outputRef} defaultSize={0} minSize={120} collapsible collapsedSize={36}
                      onResize={(size) => setOutputOpenState(size.inPixels > 40)}>
                      <OutputPanel />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                </ResizablePanel>
                <ResizableHandle />
                <ResizablePanel id="side" panelRef={sideRef} defaultSize={340} minSize={280} maxSize={560} collapsible collapsedSize={44}
                  onResize={(size) => { if (size.inPixels <= 48 && sideTab) setSideTabState(null); else if (size.inPixels > 48 && !sideTab) setSideTabState("chat"); }}>
                  <SidePanel />
                </ResizablePanel>
              </ResizablePanelGroup>
            )}
          </div>
          {!zen && <StatusBar />}
        </div>
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <ShareDialog open={shareOpen} onOpenChange={setShareOpen} />
        <ImportDialog open={importOpen} onOpenChange={setImportOpen} />
      </CallProvider>
    </WorkspaceContext.Provider>
  );
}

/** Leaves zen mode on Escape or when full screen ends. */
function ZenExit({ onExit }: { onExit: () => void }) {
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) onExit(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.fullscreenElement) onExit(); };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("fullscreenchange", onFs); window.removeEventListener("keydown", onKey); };
  }, [onExit]);
  return (
    <button type="button" onClick={onExit}
      className="fixed right-16 bottom-3 z-50 rounded-full border border-white/10 bg-panel/90 px-3 py-1 text-xs text-muted-foreground shadow-lg backdrop-blur hover:text-foreground">
      Exit zen mode · Esc
    </button>
  );
}

function MobileLayout({ explorerOpen, setExplorerOpen }: { explorerOpen: boolean; setExplorerOpen: (o: boolean) => void }) {
  const { sideTab, setSideTab, outputOpen, activeFileId } = useWorkspace();
  // Panels start closed on small screens; they open as sheets on demand.
  // The interview problem is the exception: candidates should see it first.
  useEffect(() => {
    if (sideTab !== "interview") setSideTab(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    setExplorerOpen(false);
  }, [activeFileId, setExplorerOpen]);
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1"><EditorPane /></div>
      <div className={outputOpen ? "h-[40%] border-t" : "h-9 border-t"}><OutputPanel /></div>
      <MobileNav onFiles={() => setExplorerOpen(true)} />
      <Sheet open={explorerOpen} onOpenChange={setExplorerOpen}>
        <SheetContent side="left" className="w-[85vw] max-w-xs p-0">
          <SheetTitle className="sr-only">Files</SheetTitle>
          <FileTree />
        </SheetContent>
      </Sheet>
      <Sheet open={sideTab !== null} onOpenChange={(o) => !o && setSideTab(null)}>
        <SheetContent side="right" className="w-[92vw] max-w-sm p-0" showCloseButton={false}>
          <SheetTitle className="sr-only">Room panel</SheetTitle>
          <SidePanel rail={false} />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function MobileNav({ onFiles }: { onFiles: () => void }) {
  const { client, setSideTab } = useWorkspace();
  const state = useStore(client.store);
  const items: { label: string; icon: React.ReactNode; onClick: () => void; badge?: number }[] = [
    { label: "Files", icon: <FolderTree className="size-4" />, onClick: onFiles },
    { label: "Chat", icon: <MessageSquare className="size-4" />, onClick: () => setSideTab("chat"), badge: state.unread },
    { label: "People", icon: <Users className="size-4" />, onClick: () => setSideTab("people") },
    { label: "Interview", icon: <ClipboardList className="size-4" />, onClick: () => setSideTab("interview") },
    { label: "History", icon: <History className="size-4" />, onClick: () => setSideTab("history") },
  ];
  return (
    <nav className="grid h-12 shrink-0 grid-cols-5 border-t border-white/[0.06] bg-panel" aria-label="Room panels">
      {items.map((i) => (
        <button key={i.label} type="button" onClick={i.onClick} className="relative flex flex-col items-center justify-center gap-0.5 text-[10px] text-muted-foreground active:text-foreground">
          {i.icon}
          {i.label}
          {!!i.badge && <span className="absolute top-1.5 left-1/2 ml-1.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-white">{i.badge > 9 ? "9+" : i.badge}</span>}
        </button>
      ))}
    </nav>
  );
}

function Gate({ icon, title, body, demo }: { icon: React.ReactNode; title: string; body: string; demo?: boolean }) {
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="max-w-md text-center">
        <span className="mx-auto mb-5 inline-flex size-14 items-center justify-center rounded-2xl bg-brand-soft">{icon}</span>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
        {demo ? (
          <Button asChild className="mt-6"><Link href="/demo">Start a new demo</Link></Button>
        ) : (
          <Button asChild className="mt-6"><Link href="/dashboard">Back to your rooms</Link></Button>
        )}
      </div>
    </div>
  );
}

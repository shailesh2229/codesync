"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ChevronDown, ChevronUp, CircleSlash, Clock, EyeOff, Play, Square, Terminal, TriangleAlert, XCircle } from "lucide-react";
import type { RunResult, TestResult } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { useWorkspace } from "./context";
import { useActiveSession } from "./connection-pill";

async function sha12(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

const STATUS: Record<RunResult["status"], { label: string; cls: string; icon: React.ReactNode }> = {
  queued: { label: "Queued", cls: "text-muted-foreground", icon: <Clock className="size-3.5" /> },
  running: { label: "Running", cls: "text-info", icon: <Spinner className="size-3.5" /> },
  succeeded: { label: "Finished", cls: "text-success", icon: <CheckCircle2 className="size-3.5" /> },
  failed: { label: "Failed", cls: "text-destructive", icon: <XCircle className="size-3.5" /> },
  timed_out: { label: "Timed out", cls: "text-warning", icon: <Clock className="size-3.5" /> },
  cancelled: { label: "Cancelled", cls: "text-muted-foreground", icon: <CircleSlash className="size-3.5" /> },
};

export function OutputPanel() {
  const { client, outputOpen, setOutputOpen, activeFile, run, running, me } = useWorkspace();
  const state = useStore(client.store);
  const runs = state.runs;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"output" | "tests">("output");
  const selected = runs.find((r) => r.id === selectedId) ?? runs[0] ?? null;

  useEffect(() => {
    setSelectedId(null);
    setView(runs[0]?.tests ? "tests" : "output");
  }, [runs[0]?.id, Boolean(runs[0]?.tests)]); // eslint-disable-line react-hooks/exhaustive-deps

  const session = useActiveSession();
  const [currentRev, setCurrentRev] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let t: ReturnType<typeof setTimeout>;
    const compute = () => { clearTimeout(t); t = setTimeout(() => void sha12(session.text.toString()).then(setCurrentRev), 250); };
    compute();
    session.doc.on("update", compute);
    return () => { clearTimeout(t); session.doc.off("update", compute); };
  }, [session]);
  const stale = selected && currentRev && selected.fileId === activeFile?.id && selected.revision !== currentRev;

  const cancel = async (id: string) => {
    try { client.upsertRun((await api<{ run: RunResult }>(`/runs/${id}`, { method: "DELETE" })).run); }
    catch (e) { toast.error((e as ApiError).message); }
  };

  const passed = selected?.tests?.filter((t) => t.passed).length ?? 0;
  const total = selected?.tests?.length ?? 0;
  const active = selected && (selected.status === "queued" || selected.status === "running");
  const testTone = selected?.tests && !active ? (passed === total ? "text-success" : passed > 0 ? "text-warning" : "text-destructive") : null;

  return (
    <section className="flex h-full flex-col bg-panel" aria-label="Output">
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-white/[0.06] px-2">
        <button
          type="button"
          onClick={() => setOutputOpen(!outputOpen)}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground"
          aria-expanded={outputOpen}
        >
          <Terminal className="size-3.5" /> Output
          {selected && (
            <span className={cn("ml-1 flex items-center gap-1 normal-case tracking-normal", testTone ?? STATUS[selected.status].cls)}>
              {testTone ? (passed === total ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />) : STATUS[selected.status].icon}
              {selected.tests ? `${passed}/${total} passed` : STATUS[selected.status].label}
            </span>
          )}
        </button>
        {outputOpen && selected && (
          <div className="ml-2 flex items-center rounded-md bg-white/[0.04] p-0.5 text-xs" role="tablist">
            {(["output", "tests"] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={cn("rounded px-2 py-0.5 capitalize", view === v ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {v}{v === "tests" && total > 0 ? ` ${passed}/${total}` : ""}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-1">
          {outputOpen && runs.length > 1 && (
            <select
              aria-label="Previous runs"
              className="h-7 max-w-52 rounded-md border border-white/10 bg-transparent px-2 text-xs text-muted-foreground"
              value={selected?.id}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {runs.slice(0, 20).map((r) => (
                <option key={r.id} value={r.id} className="bg-panel">{r.fileName} · {r.requesterId === me.id ? "you" : r.requesterName} · {timeAgo(r.createdAt)}</option>
              ))}
            </select>
          )}
          {active && selected && (
            <Button size="xs" variant="ghost" onClick={() => cancel(selected.id)}><Square className="size-3 fill-current" /> Stop</Button>
          )}
          <Button size="icon-xs" variant="ghost" onClick={() => setOutputOpen(!outputOpen)} aria-label={outputOpen ? "Collapse output" : "Expand output"}>
            {outputOpen ? <ChevronDown /> : <ChevronUp />}
          </Button>
        </div>
      </header>

      {outputOpen && (
        <div className="min-h-0 flex-1 overflow-auto font-mono text-[12.5px] leading-relaxed" data-testid="run-output">
          {!selected ? (
            <div className="grid h-full place-items-center p-6 text-center font-sans">
              <div>
                <p className="text-sm text-muted-foreground">Run a JavaScript file to see its output here. Everyone in the room sees the result.</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={() => run(false)} disabled={running || !activeFile}>
                  <Play className="size-3.5 fill-current" /> Run {activeFile?.name ?? "file"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/[0.04] bg-panel/95 px-4 py-1.5 font-sans text-xs text-muted-foreground backdrop-blur">
                <span><span className="text-foreground/80">{selected.fileName}</span> · revision <code className="font-mono">{selected.revision}</code></span>
                <span>by {selected.requesterId === me.id ? "you" : selected.requesterName} · {timeAgo(selected.createdAt)}</span>
                {selected.durationMs !== null && <span>{selected.durationMs} ms</span>}
                {stale && (
                  <span className="flex items-center gap-1 text-warning"><TriangleAlert className="size-3" /> The file changed since this run</span>
                )}
              </div>
              {view === "tests" && selected.tests ? (
                <TestList tests={selected.tests} />
              ) : (
                <div className="px-4 py-3">
                  {active && !selected.stdout && <p className="flex items-center gap-2 font-sans text-sm text-muted-foreground"><Spinner /> {selected.status === "queued" ? "Waiting for a runner…" : "Running in a sandbox…"}</p>}
                  {selected.stdout && <pre className="whitespace-pre-wrap break-words text-foreground/90">{selected.stdout}</pre>}
                  {selected.stderr && <pre className="mt-1 whitespace-pre-wrap break-words text-destructive">{selected.stderr}</pre>}
                  {!active && !selected.stdout && !selected.stderr && <p className="font-sans text-sm text-muted-foreground">The program finished without printing anything.</p>}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function TestList({ tests }: { tests: TestResult[] }) {
  const sorted = useMemo(() => tests, [tests]);
  return (
    <ul className="divide-y divide-white/[0.04]">
      {sorted.map((t) => (
        <li key={t.id} className="px-4 py-2.5">
          <div className="flex items-center gap-2 font-sans text-sm">
            {t.passed ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-destructive" />}
            <span className="font-medium">{t.name}</span>
            {t.hidden && <span className="flex items-center gap-1 text-xs text-muted-foreground"><EyeOff className="size-3" /> hidden</span>}
            <span className={cn("ml-auto text-xs", t.passed ? "text-success" : "text-destructive")}>{t.passed ? "Passed" : "Failed"}</span>
          </div>
          {!t.hidden && !t.passed && (
            <dl className="mt-2 grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">Expected</dt><dd className="break-all text-success/90">{t.expected}</dd>
              <dt className="text-muted-foreground">Received</dt><dd className="break-all text-destructive">{t.error ?? t.actual}</dd>
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

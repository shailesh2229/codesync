"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";
import type * as M from "monaco-editor";
import { ChevronLeft, ChevronRight, Pause, Play, Radio } from "lucide-react";
import { colorFor, languageFromName } from "@codesync/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";
import { loadMonaco } from "@/lib/monaco";
import { fromB64 } from "@/lib/collab/store";
import { cn } from "@/lib/utils";

interface PlaybackData {
  name: string;
  recording: boolean;
  truncated: boolean;
  authors: Record<string, string>;
  checkpoints: { coveredSeq: number; at: string; state: string }[];
  updates: { seq: number; at: string; authorId: string; update: string }[];
}

interface Step { at: number; authorId: string | null; payloads: Uint8Array[] }

const SPEEDS = [1, 2, 4] as const;
/** Updates by the same person this close together play as one step. */
const GROUP_MS = 1200;

function buildSteps(data: PlaybackData): { base: Uint8Array | null; steps: Step[] } {
  const [first, ...rest] = data.checkpoints;
  // Later checkpoints fill gaps where the journal was pruned; applying a full state merges idempotently.
  const events = [
    ...rest.map((c) => ({ seq: c.coveredSeq + 0.5, at: Date.parse(c.at), authorId: null as string | null, payload: fromB64(c.state) })),
    ...data.updates.map((u) => ({ seq: u.seq, at: Date.parse(u.at), authorId: u.authorId, payload: fromB64(u.update) })),
  ].sort((a, b) => a.seq - b.seq);
  const steps: Step[] = [];
  for (const e of events) {
    const last = steps.at(-1);
    if (last && e.authorId && last.authorId === e.authorId && e.at - last.at < GROUP_MS) {
      last.payloads.push(e.payload);
      last.at = e.at;
    } else {
      steps.push({ at: e.at, authorId: e.authorId, payloads: [e.payload] });
    }
  }
  return { base: first ? fromB64(first.state) : null, steps };
}

export function PlaybackDialog({ fileId, open, onOpenChange }: { fileId: string | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [data, setData] = useState<PlaybackData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const host = useRef<HTMLDivElement | null>(null);
  const editor = useRef<M.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof M | null>(null);
  const decorations = useRef<M.editor.IEditorDecorationsCollection | null>(null);
  const replay = useRef<{ doc: Y.Doc; at: number } | null>(null);
  const [editorReady, setEditorReady] = useState(false);

  useEffect(() => {
    if (!open || !fileId) return;
    setData(null);
    setError(null);
    setIndex(0);
    setPlaying(false);
    api<PlaybackData>(`/files/${fileId}/playback`).then(setData, (e: ApiError) => setError(e.message));
  }, [open, fileId]);

  const built = useMemo(() => (data ? buildSteps(data) : null), [data]);
  const total = built ? built.steps.length : 0;

  // Start at the end (the current file); people usually scrub backwards.
  useEffect(() => {
    if (built) setIndex(built.steps.length);
  }, [built]);

  // The editor mounts inside the dialog once content is ready.
  const mountRef = useCallback((el: HTMLDivElement | null) => {
    host.current = el;
    if (!el) {
      editor.current?.getModel()?.dispose();
      editor.current?.dispose();
      editor.current = null;
      setEditorReady(false);
      return;
    }
    void loadMonaco().then((monaco) => {
      if (host.current !== el) return;
      monacoRef.current = monaco as unknown as typeof M;
      const model = monaco.editor.createModel("", languageFromName(data?.name ?? ""));
      editor.current = monaco.editor.create(el, {
        model, theme: "codesync", readOnly: true, domReadOnly: true, minimap: { enabled: false }, fontSize: 13, lineHeight: 20,
        scrollBeyondLastLine: false, automaticLayout: true, renderLineHighlight: "none", padding: { top: 12, bottom: 12 },
        fontFamily: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace", ariaLabel: "Playback of the file",
      });
      decorations.current = editor.current.createDecorationsCollection();
      setEditorReady(true);
    });
  }, [data?.name]);

  // Render the document as of step `index` (0 = the starting checkpoint).
  useEffect(() => {
    if (!built || !editorReady || !editor.current || !monacoRef.current) return;
    let r = replay.current;
    if (!r || r.at > index) {
      r?.doc.destroy();
      const doc = new Y.Doc();
      if (built.base) Y.applyUpdate(doc, built.base);
      r = { doc, at: 0 };
      replay.current = r;
    }
    const before = r.doc.getText("content").toString();
    for (; r.at < index; r.at++) for (const p of built.steps[r.at]!.payloads) Y.applyUpdate(r.doc, p);
    const text = r.doc.getText("content").toString();
    const model = editor.current.getModel()!;
    if (model.getValue() !== text) model.setValue(text);
    // Highlight what this step changed.
    let start = 0;
    while (start < before.length && start < text.length && before[start] === text[start]) start++;
    let endNew = text.length;
    let endOld = before.length;
    while (endNew > start && endOld > start && before[endOld - 1] === text[endNew - 1]) { endNew--; endOld--; }
    const monaco = monacoRef.current;
    if (endNew > start) {
      const a = model.getPositionAt(start);
      const b = model.getPositionAt(endNew);
      decorations.current?.set([{ range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column), options: { className: "cs-playback-change", isWholeLine: false } }]);
      editor.current.revealPositionInCenterIfOutsideViewport(b);
    } else {
      decorations.current?.clear();
    }
  }, [built, index, editorReady]);

  useEffect(() => () => { replay.current?.doc.destroy(); replay.current = null; }, [fileId, open]);

  // Playback timing follows the real gaps between steps, compressed and sped up.
  useEffect(() => {
    if (!playing || !built) return;
    if (index >= total) { setPlaying(false); return; }
    const prev = index === 0 ? built.steps[0]!.at : built.steps[index - 1]!.at;
    const gap = Math.min(1200, Math.max(70, (built.steps[index]!.at - prev) / 4)) / speed;
    const t = setTimeout(() => setIndex((i) => Math.min(total, i + 1)), gap);
    return () => clearTimeout(t);
  }, [playing, index, built, total, speed]);

  const step = index > 0 ? built?.steps[index - 1] : null;
  const author = step?.authorId ? data?.authors[step.authorId] ?? "Former member" : step ? "Checkpoint" : "Start";
  const when = step ? new Date(step.at) : data?.checkpoints[0] ? new Date(data.checkpoints[0].at) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setPlaying(false); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Playback{data ? ` · ${data.name}` : ""}</DialogTitle>
          <DialogDescription>
            Replays how this file changed since it was created or last restored.
            {data && !data.recording && " Recording is off in this room, so recent history may be incomplete."}
            {data?.truncated && " Only the first 20,000 changes are shown."}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="py-10 text-center text-sm text-destructive">{error}</p>
        ) : !data ? (
          <div className="grid h-[55vh] place-items-center"><Spinner className="size-6 text-brand" label="Loading history" /></div>
        ) : (
          <div className="grid gap-3">
            <div ref={mountRef} className="h-[55vh] overflow-hidden rounded-lg border border-white/[0.07]" data-testid="playback-editor" />
            <div className="flex flex-wrap items-center gap-2">
              <Button size="icon" variant="secondary" className="size-8" onClick={() => { setPlaying(false); setIndex((i) => Math.max(0, i - 1)); }} disabled={index === 0} aria-label="Previous change"><ChevronLeft /></Button>
              <Button size="icon" className="size-8" onClick={() => { if (index >= total) setIndex(0); setPlaying((p) => !p); }} disabled={total === 0} aria-label={playing ? "Pause" : "Play"} data-testid="playback-play">
                {playing ? <Pause className="fill-current" /> : <Play className="fill-current" />}
              </Button>
              <Button size="icon" variant="secondary" className="size-8" onClick={() => { setPlaying(false); setIndex((i) => Math.min(total, i + 1)); }} disabled={index >= total} aria-label="Next change"><ChevronRight /></Button>
              <div className="flex rounded-md border border-white/10 p-0.5" role="radiogroup" aria-label="Speed">
                {SPEEDS.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={speed === s} onClick={() => setSpeed(s)}
                    className={cn("rounded px-2 py-0.5 text-xs tabular-nums", speed === s ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {s}×
                  </button>
                ))}
              </div>
              <input
                type="range" min={0} max={total} value={index}
                onChange={(e) => { setPlaying(false); setIndex(Number(e.target.value)); }}
                className="min-w-40 flex-1 accent-[var(--brand)]"
                aria-label="Timeline" aria-valuetext={`Change ${index} of ${total}`}
                data-testid="playback-scrubber"
              />
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums" aria-live="polite">
                {step?.authorId && <span className="size-2 rounded-full" style={{ background: colorFor(step.authorId) }} aria-hidden="true" />}
                <span className="truncate">{author}</span>
                {when && <span>· {when.toLocaleTimeString()}</span>}
                <span>· {index}/{total}</span>
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A small "recording" marker with the disclosure everyone in the room sees. */
export function RecordingNotice({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground" title="Edits in this room are kept so the session can be replayed. The room owner can turn this off.">
      <Radio className="size-3 text-destructive/80" aria-hidden="true" /> Playback recording on
    </span>
  );
}

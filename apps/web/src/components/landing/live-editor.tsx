"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type * as M from "monaco-editor";
import { Play, RotateCcw, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { loadMonaco } from "@/lib/monaco";
import { MonacoBinding } from "@/lib/collab/monaco-binding";
import { runInSandbox } from "@/lib/sandbox";
import { cn } from "@/lib/utils";

const SEED = `// Type anywhere in "You". Maya edits the same document.
function greet(name) {
  return \`Hello, \${name}!\`;
}

console.log(greet("world"));
`;

const MAYA_SCRIPT = [
  { after: 'console.log(greet("world"));', text: '\nconsole.log(greet("Maya"));' },
  { after: "function greet(name) {", text: "\n  // Maya: trim stray spaces first\n  name = name.trim();" },
];

const YOU = { userId: "demo-you", displayName: "You", color: "#7cc6ff" };
const MAYA = { userId: "demo-maya", displayName: "Maya", color: "#f5a25d" };
const LATENCY_MS = 140;

type Output = { status: string; text: string } | null;

/**
 * A self-contained collaboration demo on the landing page. Two Yjs documents
 * stand in for two browsers; updates travel between them with a small delay,
 * and the "offline" switch queues them to show how edits merge on reconnect.
 * Nothing here talks to the server.
 */
export function LiveEditorDemo() {
  const frameRef = useRef<HTMLDivElement>(null);
  const youRef = useRef<HTMLDivElement>(null);
  const mayaRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [mayaTyping, setMayaTyping] = useState(false);
  const [output, setOutput] = useState<Output>(null);
  const [running, setRunning] = useState(false);
  const [version, setVersion] = useState(0);
  const forceType = useRef(false);
  const api = useRef<{ docA: Y.Doc; setOnline: (v: boolean) => void } | null>(null);

  // Load Monaco only once the demo scrolls into view.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setVisible(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let disposed = false;
    const cleanups: (() => void)[] = [];

    void loadMonaco().then((monaco) => {
      if (disposed || !youRef.current || !mayaRef.current) return;
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.getText("content").insert(0, SEED);
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), "net");

      // The "network": each direction has a queue, delivered after a delay when online.
      let isOnline = true;
      const queues = { ab: [] as Uint8Array[], ba: [] as Uint8Array[] };
      const updateQueued = () => setQueued(queues.ab.length + queues.ba.length);
      const deliver = (dir: "ab" | "ba") => {
        if (!isOnline) return;
        const target = dir === "ab" ? docB : docA;
        const batch = queues[dir].splice(0);
        updateQueued();
        if (batch.length) setTimeout(() => { for (const u of batch) Y.applyUpdate(target, u, "net"); }, LATENCY_MS);
      };
      const onA = (u: Uint8Array, origin: unknown) => { if (origin !== "net") { queues.ab.push(u); updateQueued(); deliver("ab"); } };
      const onB = (u: Uint8Array, origin: unknown) => { if (origin !== "net") { queues.ba.push(u); updateQueued(); deliver("ba"); } };
      docA.on("update", onA);
      docB.on("update", onB);

      const options: M.editor.IStandaloneEditorConstructionOptions = {
        theme: "codesync",
        fontSize: 13,
        lineHeight: 21,
        fontFamily: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        lineNumbersMinChars: 2,
        glyphMargin: false,
        folding: false,
        renderLineHighlight: "none",
        overviewRulerLanes: 0,
        padding: { top: 12, bottom: 12 },
        scrollbar: { alwaysConsumeMouseWheel: false, verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
        tabSize: 2,
        ariaLabel: "",
      };
      const modelA = monaco.editor.createModel("", "javascript");
      const modelB = monaco.editor.createModel("", "javascript");
      const edA = monaco.editor.create(youRef.current, { ...options, model: modelA, ariaLabel: "Your editor (try typing here)" });
      const edB = monaco.editor.create(mayaRef.current, { ...options, model: modelB, ariaLabel: "Maya's editor (you can type here too)" });
      const bindA = new MonacoBinding(monaco, docA.getText("content"), modelA, edA);
      const bindB = new MonacoBinding(monaco, docB.getText("content"), modelB, edB);

      let typingRun = 0;
      // Presence: your caret shows on Maya's screen; Maya's caret shows on yours.
      let mayaPos: Y.RelativePosition | null = null;
      const encode = (p: Y.RelativePosition) => btoa(String.fromCharCode(...Y.encodeRelativePosition(p)));
      const paint = () => {
        const mine = bindA.localPresence();
        bindB.renderRemote(mine && edA.hasTextFocus() ? [{ ...YOU, fileId: "f", ...mine, socketId: "a" }] : []);
        // When the visitor types on Maya's screen, their caret there is "Maya's" caret on the other side.
        const onB = edB.hasTextFocus() ? bindB.localPresence() : null;
        bindA.renderRemote(
          onB ? [{ ...MAYA, fileId: "f", ...onB, socketId: "b" }]
          : mayaPos ? [{ ...MAYA, fileId: "f", anchor: encode(mayaPos), head: encode(mayaPos), socketId: "b" }] : [],
        );
      };
      const subs = [
        edA.onDidChangeCursorPosition(paint), edA.onDidFocusEditorText(paint), edA.onDidBlurEditorText(paint),
        edB.onDidChangeCursorPosition(paint), edB.onDidBlurEditorText(paint),
        // Typing on Maya's side stops her script so the visitor isn't racing a bot.
        edB.onDidFocusEditorText(() => { typingRun++; setMayaTyping(false); paint(); }),
      ];
      docA.on("afterTransaction", paint);
      docB.on("afterTransaction", paint);

      const mayaType = async () => {
        const run = ++typingRun;
        setMayaTyping(true);
        const text = docB.getText("content");
        for (const step of MAYA_SCRIPT) {
          const at = text.toString().indexOf(step.after);
          let index = at >= 0 ? at + step.after.length : text.length;
          for (const ch of step.text) {
            if (disposed || run !== typingRun) return;
            docB.transact(() => text.insert(index, ch), "maya");
            index += 1;
            mayaPos = Y.createRelativePositionFromTypeIndex(text, index, -1);
            paint();
            await new Promise((r) => setTimeout(r, ch === "\n" ? 220 : 45 + Math.random() * 55));
          }
          await new Promise((r) => setTimeout(r, 700));
        }
        if (run === typingRun) setMayaTyping(false);
      };

      api.current = { docA, setOnline: (v) => { isOnline = v; if (v) { deliver("ab"); deliver("ba"); } } };
      setOnline(true);
      setQueued(0);
      setReady(true);

      // Start Maya after a moment, unless the visitor prefers less motion.
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches && !forceType.current;
      const t = reduce ? null : setTimeout(() => void mayaType(), 1200);

      cleanups.push(() => {
        if (t) clearTimeout(t);
        typingRun++;
        subs.forEach((s) => s.dispose());
        bindA.destroy();
        bindB.destroy();
        edA.dispose();
        edB.dispose();
        modelA.dispose();
        modelB.dispose();
        docA.destroy();
        docB.destroy();
        api.current = null;
      });
    });

    return () => {
      disposed = true;
      setReady(false);
      cleanups.forEach((c) => c());
    };
  }, [visible, version]);

  const toggleOnline = useCallback(() => {
    setOnline((v) => {
      api.current?.setOnline(!v);
      return !v;
    });
  }, []);

  const run = async () => {
    const source = api.current?.docA.getText("content").toString();
    if (source === undefined) return;
    setRunning(true);
    const res = await runInSandbox({
      runId: `landing-${Date.now()}`, source, functionName: "solve", tests: [], limits: { wallClockMs: 3000, outputBytes: 8192 },
    });
    setRunning(false);
    setOutput({ status: res.status, text: (res.stdout + (res.stderr ? `\n${res.stderr}` : "")).trim() || "(no output)" });
  };

  return (
    <div ref={frameRef} className="relative mx-auto w-full max-w-5xl">
      <div className="absolute -inset-px rounded-2xl bg-gradient-to-b from-white/15 to-white/0" aria-hidden="true" />
      <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d1017]/95 shadow-[0_40px_120px_-30px_rgba(124,108,242,0.45)] backdrop-blur">
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-3 py-2 sm:px-4">
          <div className="hidden gap-1.5 sm:flex" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
          </div>
          <span className="font-mono text-xs text-foreground/70 sm:ml-2">greet.js</span>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]",
              online ? "border-success/30 bg-success/10 text-success" : "border-warning/35 bg-warning/10 text-warning",
            )}
            aria-live="polite"
          >
            <span className={cn("size-1.5 rounded-full", online ? "bg-success" : "bg-warning")} aria-hidden="true" />
            {online ? (queued ? "Syncing changes" : "All changes synced") : `Offline · ${queued} queued`}
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-foreground/80" onClick={toggleOnline} disabled={!ready} aria-pressed={!online}>
              {online ? <WifiOff className="size-3.5" /> : <Wifi className="size-3.5" />} {online ? "Go offline" : "Reconnect"}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-foreground/80" onClick={() => { forceType.current = true; setOutput(null); setVersion((v) => v + 1); }} disabled={!ready}>
              <RotateCcw className="size-3.5" /> Replay
            </Button>
            <Button size="sm" className="h-7 px-2.5 text-xs" onClick={run} disabled={!ready || running} data-testid="landing-run">
              {running ? <Spinner /> : <Play className="size-3 fill-current" />} Run
            </Button>
          </div>
        </div>

        <div className="grid md:grid-cols-2">
          <Pane label="You" color={YOU.color} hint="Click and type" ready={ready}>
            <div ref={youRef} className="h-[200px] md:h-[264px]" />
          </Pane>
          <Pane label="Maya's screen" color={MAYA.color} hint={mayaTyping ? "typing… (click to take over)" : "you can type here too"} ready={ready} className="border-t border-white/[0.06] md:border-t-0 md:border-l">
            <div ref={mayaRef} className="h-[200px] md:h-[264px]" />
          </Pane>
        </div>

        <div className="border-t border-white/[0.06] bg-black/20 px-4 py-2.5 font-mono text-xs" aria-live="polite">
          {output ? (
            <pre className={cn("max-h-28 overflow-auto whitespace-pre-wrap", output.status === "succeeded" ? "text-foreground/85" : "text-destructive")}>{output.text}</pre>
          ) : (
            <p className="text-foreground/55">
              Press <span className="text-foreground/80">Run</span> to execute your copy in a sandboxed worker. Go offline, type on both screens, then reconnect to watch the edits merge.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Pane({ label, color, hint, ready, className, children }: { label: string; color: string; hint: string; ready: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("relative", className)}>
      <div className="flex items-center gap-2 px-4 pt-2.5 text-[11px]">
        <span className="size-2 rounded-full" style={{ background: color }} aria-hidden="true" />
        <span className="font-medium text-foreground/85">{label}</span>
        <span className="text-foreground/50">{hint}</span>
      </div>
      {!ready && (
        <pre className="pointer-events-none absolute inset-x-0 top-8 px-5 py-3 font-mono text-[13px] leading-[21px] text-foreground/45" aria-hidden="true">{SEED}</pre>
      )}
      <div className={cn("transition-opacity duration-300", ready ? "opacity-100" : "opacity-0")}>{children}</div>
    </div>
  );
}

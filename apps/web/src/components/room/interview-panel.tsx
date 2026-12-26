"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BadgeCheck, BookOpen, CheckCircle2, Code2, EyeOff, FileDown, Flag, Lock, Pause, Play, Plus, Trash2, Trophy, UserRound,
} from "lucide-react";
import {
  can, formatClock, QUESTIONS, starterCode, type Difficulty, type InterviewState, type Question, type TestCase,
} from "@codesync/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { timeAgo } from "@/lib/format";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { uid } from "@/lib/collab/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Markdown } from "@/components/app/markdown";
import { useWorkspace } from "./context";
import { useInterviewRemaining } from "./interview-clock";
import { cn } from "@/lib/utils";

const STATUS_LABEL = { draft: "Not started", running: "In progress", paused: "Paused", ended: "Ended" } as const;

export function InterviewPanel() {
  const { client, detail } = useWorkspace();
  const state = useStore(client.store);
  const host = can(detail.role, "interview:host");
  const [full, setFull] = useState<InterviewState | null>(null);
  const [creating, setCreating] = useState(false);

  const loadFull = useCallback(async () => {
    if (!host) return;
    const res = await api<{ interview: InterviewState | null }>(`/rooms/${detail.room.id}/interview`).catch(() => null);
    setFull(res?.interview ?? null);
  }, [host, detail.room.id]);

  useEffect(() => { void loadFull(); }, [loadFull, state.interview?.id, state.interview?.status]);

  const interview = host ? (full && full.id === state.interview?.id ? { ...full, ...pickLive(state.interview) } : state.interview) : state.interview;

  if (!interview || creating) {
    if (!host) {
      return (
        <Empty title="No interview in this room" body="When the host starts an interview, the problem, timer and tests show up here." />
      );
    }
    return <CreateInterview onCancel={interview ? () => setCreating(false) : undefined} onCreated={(i) => { client.setInterview(i); setFull(i); setCreating(false); }} />;
  }

  return <InterviewView interview={interview} host={host} onNew={() => setCreating(true)} onChanged={(i) => { setFull(i); client.setInterview(i); }} />;
}

function pickLive(i: InterviewState | null) {
  if (!i) return {};
  return { status: i.status, deadline: i.deadline, remainingMs: i.remainingMs, serverNow: i.serverNow, allowAi: i.allowAi, allowRun: i.allowRun };
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1 text-xs text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function InterviewView({ interview, host, onNew, onChanged }: { interview: InterviewState; host: boolean; onNew: () => void; onChanged: (i: InterviewState) => void }) {
  const { run, running } = useWorkspace();
  const left = useInterviewRemaining();
  const [busy, setBusy] = useState(false);
  const [editTests, setEditTests] = useState(false);

  const update = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await api<{ interview: InterviewState }>(`/interviews/${interview.id}`, { method: "PATCH", body });
      onChanged(res.interview);
    } catch (e) { toast.error((e as ApiError).message); }
    finally { setBusy(false); }
  };

  const pct = left !== null && interview.durationMs ? Math.max(0, Math.min(1, left / interview.durationMs)) : 0;
  const low = left !== null && left < 5 * 60_000 && interview.status === "running";

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-5 p-4">
        <div>
          <div className="flex items-center gap-2">
            <span className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-medium",
              interview.status === "running" ? "bg-success/15 text-success" : interview.status === "paused" ? "bg-warning/15 text-warning" : "bg-white/5 text-muted-foreground",
            )}>{STATUS_LABEL[interview.status]}</span>
            {interview.difficulty && <DifficultyBadge d={interview.difficulty} />}
            <span className="text-xs text-muted-foreground">{Math.round(interview.durationMs / 60000)} min · {interview.language === "python" ? "Python" : "JavaScript"}</span>
          </div>
          <h3 className="mt-2 text-base font-semibold">{interview.title}</h3>
          <RoleNote host={host} />
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
          <div className="flex items-end justify-between">
            <span className="text-xs text-muted-foreground">Time left</span>
            <span className={cn("font-mono text-3xl font-semibold tabular-nums", low && "text-warning", interview.status === "ended" && "text-muted-foreground")} data-testid="interview-clock">
              {formatClock(left ?? interview.durationMs)}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5" role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Time remaining">
            <div className={cn("h-full rounded-full transition-[width] duration-300", low ? "bg-warning" : "bg-brand")} style={{ width: `${pct * 100}%` }} />
          </div>
          {host && interview.status !== "ended" && (
            <div className="mt-4 flex gap-2">
              {interview.status === "draft" && <Button size="sm" onClick={() => update({ action: "start" })} disabled={busy}><Play className="fill-current" /> Start interview</Button>}
              {interview.status === "running" && <Button size="sm" variant="secondary" onClick={() => update({ action: "pause" })} disabled={busy}><Pause /> Pause</Button>}
              {interview.status === "paused" && <Button size="sm" onClick={() => update({ action: "resume" })} disabled={busy}><Play className="fill-current" /> Resume</Button>}
              {interview.status !== "draft" && (
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy}
                  onClick={() => confirm("End the interview now? The candidate can no longer run tests.") && update({ action: "end" })}>
                  <Flag /> End
                </Button>
              )}
            </div>
          )}
        </div>

        <section>
          <h4 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Problem</h4>
          <Markdown text={interview.prompt} className="text-sm" />
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Tests · {interview.testCases.length}</h4>
            {host && interview.status !== "ended" && <Button size="xs" variant="ghost" onClick={() => setEditTests((v) => !v)}>{editTests ? "Done" : "Edit"}</Button>}
          </div>
          {editTests ? (
            <TestCaseEditor initial={interview.testCases as TestCase[]} onSave={async (cases) => { await update({ testCases: cases }); setEditTests(false); }} />
          ) : (
            <ul className="space-y-1.5">
              {interview.testCases.map((t) => (
                <li key={t.id} className="rounded-lg border border-white/[0.06] px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 font-medium">{t.name}{t.hidden && <span className="ml-auto flex items-center gap-1 font-normal text-muted-foreground"><EyeOff className="size-3" /> hidden</span>}</div>
                  {(!t.hidden || host) && t.input !== "" && (
                    <p className="mt-1 font-mono break-all text-muted-foreground">{interview.functionName}({formatArgs(t.input)}) <span className="text-foreground/40">→</span> <span className="text-foreground/80">{t.expected}</span></p>
                  )}
                </li>
              ))}
              {interview.testCases.length === 0 && <li className="text-xs text-muted-foreground">No tests yet.</li>}
            </ul>
          )}
          {interview.allowRun && interview.status !== "ended" && interview.testCases.length > 0 && (
            <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => run(true)} disabled={running || interview.status !== "running" && !host}>
              <CheckCircle2 /> Run tests
            </Button>
          )}
        </section>

        {host && (
          <section className="space-y-3 rounded-xl border border-white/[0.06] p-3">
            <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Candidate permissions</h4>
            <Toggle label="Allow running code" help="Lets the candidate run code and tests." checked={interview.allowRun} disabled={busy || interview.status === "ended"} onChange={(v) => update({ allowRun: v })} />
            <Toggle label="Allow AI assistant" help="Off by default during interviews." checked={interview.allowAi} disabled={busy || interview.status === "ended"} onChange={(v) => update({ allowAi: v })} />
          </section>
        )}

        {host && <PrivateNotes id={interview.id} />}
        {host && interview.status !== "draft" && <Submissions id={interview.id} />}
        {host && interview.status === "ended" && <Summary id={interview.id} onNew={onNew} />}
      </div>
    </div>
  );
}

function Toggle({ label, help, checked, disabled, onChange }: { label: string; help: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  const id = `t-${label.replace(/\s/g, "")}`;
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <Label htmlFor={id} className="text-sm">{label}</Label>
        <p className="text-xs text-muted-foreground">{help}</p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

interface Summary { totalRuns: number; testRuns: number; best: { passed: number; total: number } | null; last: { passed: number; total: number } | null; usedMs: number; timeline: { id: string; passed: number; total: number; at: string }[] }

function Summary({ id, onNew }: { id: string; onNew: () => void }) {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { api<{ summary: Summary }>(`/interviews/${id}/summary`).then((r) => setS(r.summary)).catch(() => {}); }, [id]);
  if (!s) return null;
  return (
    <section className="rounded-xl border border-brand/25 bg-brand-soft p-4">
      <h4 className="flex items-center gap-2 text-sm font-semibold"><Trophy className="size-4 text-brand" /> Summary</h4>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <Stat label="Best result" value={s.best ? `${s.best.passed}/${s.best.total}` : "No test runs"} />
        <Stat label="Last result" value={s.last ? `${s.last.passed}/${s.last.total}` : "—"} />
        <Stat label="Time used" value={formatClock(s.usedMs)} />
        <Stat label="Runs" value={`${s.totalRuns} (${s.testRuns} with tests)`} />
      </dl>
      {s.timeline.length > 1 && (
        <div className="mt-4 flex h-10 items-end gap-1" aria-label="Test results over time">
          {s.timeline.map((t) => (
            <span key={t.id} className="flex-1 rounded-sm bg-brand/70" style={{ height: `${Math.max(8, (t.passed / Math.max(1, t.total)) * 100)}%` }} title={`${t.passed}/${t.total}`} />
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" asChild><a href={`/interviews/${id}/report`} target="_blank" rel="noreferrer"><FileDown /> Export PDF report</a></Button>
        <Button size="sm" variant="secondary" onClick={onNew}><Plus /> New interview</Button>
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>;
}

const DEFAULT_PROMPT = `Write a function \`solve(nums, target)\` that returns the indices of the two numbers that add up to \`target\`.

- Each input has exactly one solution.
- You may not use the same element twice.
- Return the indices in increasing order.`;

function CreateInterview({ onCreated, onCancel }: { onCreated: (i: InterviewState) => void; onCancel?: () => void }) {
  const { detail, client, openFile } = useWorkspace();
  const roomState = useStore(client.store);
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [language, setLanguage] = useState<"javascript" | "python">("javascript");
  const [insertStarter, setInsertStarter] = useState(true);
  const [title, setTitle] = useState("Two sum");
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [minutes, setMinutes] = useState(45);
  const [fn, setFn] = useState("solve");
  const [cases, setCases] = useState<TestCase[]>([
    { id: uid(), name: "Example", input: "[[2,7,11,15], 9]", expected: "[0,1]" },
    { id: uid(), name: "Middle pair", input: "[[3,2,4], 6]", expected: "[1,2]" },
    { id: uid(), name: "Duplicates", input: "[[3,3], 6]", expected: "[0,1]", hidden: true },
  ]);
  const [allowRun, setAllowRun] = useState(true);
  const [allowAi, setAllowAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const pick = (q: Question) => {
    setQuestionId(q.id);
    setDifficulty(q.difficulty);
    setTitle(q.title);
    setPrompt(q.prompt);
    setMinutes(q.minutes);
    setFn(q.functionName);
    setCases(q.testCases.map((t) => ({ ...t, id: uid() })));
  };

  const custom = () => {
    setQuestionId(null);
    setDifficulty(null);
  };

  /** Adds solution.js / solution.py with the starter code, unless it already exists. */
  const addStarterFile = async () => {
    const name = language === "python" ? "solution.py" : "solution.js";
    const existing = roomState.files.find((f) => f.parentId === null && f.name === name);
    if (existing) return openFile(existing.id);
    const q = QUESTIONS.find((x) => x.id === questionId);
    const content = starterCode({ title, functionName: fn, params: q?.params ?? [] }, language);
    const res = await api<{ file: { id: string } }>(`/rooms/${detail.room.id}/files`, { method: "POST", body: { name, kind: "file", parentId: null, content } });
    openFile(res.file.id);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const res = await api<{ interview: InterviewState }>(`/rooms/${detail.room.id}/interviews`, {
        method: "POST",
        body: { title, prompt, durationMinutes: minutes, functionName: fn, testCases: cases, allowRun, allowAi, questionId, difficulty, language },
      });
      if (insertStarter) await addStarterFile().catch((err: ApiError) => toast.error(`Couldn't add the starter file: ${err.message}`));
      toast.success("Interview created", { description: "Start it when the candidate is ready." });
      onCreated(res.interview);
    } catch (err) {
      const e2 = err as ApiError;
      setErrors(e2.fields ?? {});
      toast.error(e2.message);
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="h-full overflow-y-auto">
      <div className="space-y-4 p-4">
        <div>
          <h3 className="text-sm font-semibold">Set up an interview</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">The candidate sees the problem and a shared timer. Hidden tests show only pass or fail.</p>
        </div>
        <QuestionPicker selected={questionId} onPick={pick} onCustom={custom} />
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Language">
          {(["javascript", "python"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={language === l}
              onClick={() => setLanguage(l)}
              className={cn("rounded-lg border px-3 py-2 text-left text-xs", language === l ? "border-brand/60 bg-brand-soft text-foreground" : "border-white/[0.08] text-muted-foreground hover:bg-white/[0.03]")}
            >
              <span className="block text-sm font-medium text-foreground">{l === "python" ? "Python" : "JavaScript"}</span>
              {l === "python" ? "solution.py" : "solution.js"}
            </button>
          ))}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-title">Title</Label>
          <Input id="iv-title" value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="iv-prompt">Problem (Markdown)</Label>
          <Textarea id="iv-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={7} className="font-mono text-xs" aria-invalid={!!errors.prompt} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="iv-min">Minutes</Label>
            <Input id="iv-min" type="number" min={5} max={240} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-invalid={!!errors.durationMinutes} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="iv-fn">Function</Label>
            <Input id="iv-fn" value={fn} onChange={(e) => setFn(e.target.value)} className="font-mono" aria-invalid={!!errors.functionName} />
          </div>
        </div>
        {(errors.functionName || errors.durationMinutes) && <p className="text-xs text-destructive">{errors.functionName ?? errors.durationMinutes}</p>}
        <div>
          <Label className="mb-1.5 block">Tests</Label>
          <TestCaseFields cases={cases} setCases={setCases} />
        </div>
        <div className="space-y-3 rounded-xl border border-white/[0.06] p-3">
          <Toggle label="Allow running code" help="The candidate can run code and tests." checked={allowRun} onChange={setAllowRun} />
          <Toggle label="Allow AI assistant" help="Usually off for interviews." checked={allowAi} onChange={setAllowAi} />
          <Toggle label="Add starter code" help={`Creates ${language === "python" ? "solution.py" : "solution.js"} with the function signature if it doesn't exist.`} checked={insertStarter} onChange={setInsertStarter} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create interview"}</Button>
          {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
        </div>
      </div>
    </form>
  );
}

function TestCaseEditor({ initial, onSave }: { initial: TestCase[]; onSave: (c: TestCase[]) => Promise<void> }) {
  const [cases, setCases] = useState(initial);
  return (
    <div className="space-y-3">
      <TestCaseFields cases={cases} setCases={setCases} />
      <Button size="sm" onClick={() => onSave(cases)}>Save tests</Button>
    </div>
  );
}

function TestCaseFields({ cases, setCases }: { cases: TestCase[]; setCases: (c: TestCase[]) => void }) {
  const patch = (id: string, p: Partial<TestCase>) => setCases(cases.map((c) => (c.id === id ? { ...c, ...p } : c)));
  return (
    <div className="space-y-2">
      {cases.map((c, i) => (
        <div key={c.id} className="space-y-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
          <div className="flex items-center gap-2">
            <Input value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} className="h-7 text-xs" aria-label={`Test ${i + 1} name`} />
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Switch checked={!!c.hidden} onCheckedChange={(v) => patch(c.id, { hidden: v })} aria-label="Hidden" size="sm" /> Hidden
            </label>
            <Button type="button" size="icon-xs" variant="ghost" onClick={() => setCases(cases.filter((x) => x.id !== c.id))} aria-label={`Delete test ${i + 1}`}><Trash2 /></Button>
          </div>
          <Input value={c.input} onChange={(e) => patch(c.id, { input: e.target.value })} placeholder="Arguments as a JSON array, e.g. [[1,2], 3]" className="h-7 font-mono text-xs" aria-label={`Test ${i + 1} arguments`} />
          <Input value={c.expected} onChange={(e) => patch(c.id, { expected: e.target.value })} placeholder="Expected result as JSON" className="h-7 font-mono text-xs" aria-label={`Test ${i + 1} expected`} />
        </div>
      ))}
      <Button type="button" size="xs" variant="ghost" onClick={() => setCases([...cases, { id: uid(), name: `Test ${cases.length + 1}`, input: "[]", expected: "null" }])} disabled={cases.length >= 30}>
        <Plus /> Add test
      </Button>
    </div>
  );
}

/** Shows a JSON argument list like [[2,7], 9] as "[2,7], 9". */
function formatArgs(input: string) {
  try {
    const args = JSON.parse(input);
    return Array.isArray(args) ? args.map((a) => JSON.stringify(a)).join(", ") : JSON.stringify(args);
  } catch {
    return input;
  }
}

const DIFF_STYLE: Record<Difficulty, string> = {
  easy: "border-success/30 bg-success/10 text-success",
  medium: "border-warning/30 bg-warning/10 text-warning",
  hard: "border-destructive/35 bg-destructive/10 text-destructive",
};

function DifficultyBadge({ d }: { d: Difficulty }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize", DIFF_STYLE[d])}>{d}</span>;
}

function RoleNote({ host }: { host: boolean }) {
  const { detail } = useWorkspace();
  const viewer = detail.role === "viewer";
  return (
    <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-xs text-foreground/75" data-testid="interview-role">
      <UserRound className="size-3.5" aria-hidden="true" />
      {host ? "You're the interviewer. Notes and hidden tests are visible only to you." : viewer ? "You're observing this interview." : "You're the candidate. AI help is off unless the interviewer allows it."}
    </p>
  );
}

function QuestionPicker({ selected, onPick, onCustom }: { selected: string | null; onPick: (q: Question) => void; onCustom: () => void }) {
  const [filter, setFilter] = useState<Difficulty | "all">("all");
  const list = useMemo(() => QUESTIONS.filter((q) => filter === "all" || q.difficulty === filter), [filter]);
  return (
    <section className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"><BookOpen className="size-3.5" /> Question library</h4>
        <div className="flex gap-1" role="tablist" aria-label="Difficulty">
          {(["all", "easy", "medium", "hard"] as const).map((d) => (
            <button key={d} type="button" role="tab" aria-selected={filter === d} onClick={() => setFilter(d)}
              className={cn("rounded-md px-1.5 py-0.5 text-[11px] capitalize", filter === d ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {d}
            </button>
          ))}
        </div>
      </div>
      <ul className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {list.map((q) => (
          <li key={q.id}>
            <button type="button" onClick={() => onPick(q)} aria-pressed={selected === q.id}
              className={cn("w-full rounded-lg border px-2.5 py-2 text-left transition-colors", selected === q.id ? "border-brand/60 bg-brand-soft" : "border-transparent hover:bg-white/[0.04]")}>
              <span className="flex items-center gap-2 text-sm font-medium">{q.title} <span className="ml-auto"><DifficultyBadge d={q.difficulty} /></span></span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{q.minutes} min · {q.topics.join(", ")} · {q.testCases.filter((t) => t.hidden).length} hidden tests</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onCustom} aria-pressed={selected === null}
        className={cn("mt-1 w-full rounded-lg border px-2.5 py-2 text-left text-sm", selected === null ? "border-brand/60 bg-brand-soft" : "border-transparent text-muted-foreground hover:bg-white/[0.04]")}>
        Custom question <span className="text-xs text-muted-foreground">· write your own prompt and tests below</span>
      </button>
    </section>
  );
}

function PrivateNotes({ id }: { id: string }) {
  const [notes, setNotes] = useState<string | null>(null);
  const [saved, setSaved] = useState<"saved" | "saving" | "error">("saved");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api<{ notes: string }>(`/interviews/${id}/notes`).then((r) => setNotes(r.notes), () => setNotes(""));
  }, [id]);

  const change = (text: string) => {
    setNotes(text);
    setSaved("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api(`/interviews/${id}`, { method: "PATCH", body: { hostNotes: text } }).then(() => setSaved("saved"), () => setSaved("error"));
    }, 700);
  };

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"><Lock className="size-3" /> Private notes</h4>
        <span className={cn("text-[11px]", saved === "error" ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
          {notes === null ? "" : saved === "saving" ? "Saving…" : saved === "error" ? "Not saved" : "Saved"}
        </span>
      </div>
      <Textarea
        value={notes ?? ""}
        onChange={(e) => change(e.target.value)}
        disabled={notes === null}
        rows={5}
        maxLength={20000}
        placeholder="Only you can see these. They're included in the report."
        className="text-sm"
        aria-label="Private interview notes"
        data-testid="interview-notes"
      />
    </section>
  );
}

interface Submission {
  id: string; at: string; withTests: boolean; status: string; revision: string; verified: boolean;
  passed: number | null; total: number | null; by: string; language: string;
}

function Submissions({ id }: { id: string }) {
  const { client } = useWorkspace();
  const state = useStore(client.store);
  const [list, setList] = useState<Submission[] | null>(null);
  const [view, setView] = useState<{ run: Submission; source: string } | null>(null);
  const latest = state.runs[0];
  const key = `${latest?.id}:${latest?.status}`;

  useEffect(() => {
    api<{ summary: { submissions: Submission[] } }>(`/interviews/${id}/summary`).then((r) => setList(r.summary.submissions), () => {});
  }, [id, key]);

  const open = async (run: Submission) => {
    try {
      const r = await api<{ source: string }>(`/interviews/${id}/runs/${run.id}/source`);
      setView({ run, source: r.source });
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  if (!list) return null;
  return (
    <section>
      <h4 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Submissions · {list.length}</h4>
      {list.length === 0 ? (
        <p className="text-xs text-muted-foreground">No runs yet.</p>
      ) : (
        <ul className="space-y-1">
          {[...list].reverse().slice(0, 30).map((r) => (
            <li key={r.id} className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-2.5 py-1.5 text-xs">
              <span className={cn("w-10 font-mono font-medium tabular-nums", r.total ? (r.passed === r.total ? "text-success" : r.passed ? "text-warning" : "text-destructive") : "text-muted-foreground")}>
                {r.total ? `${r.passed}/${r.total}` : "run"}
              </span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.by} · {timeAgo(r.at)}</span>
              {r.withTests && (
                r.verified
                  ? <span className="inline-flex items-center gap-1 text-success" title="Executed by the interviewer's browser or the server runner"><BadgeCheck className="size-3.5" /> verified</span>
                  : <span className="text-muted-foreground" title="Executed in the candidate's own browser">self-run</span>
              )}
              <Button size="icon-xs" variant="ghost" onClick={() => open(r)} aria-label="View submitted code"><Code2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={view !== null} onOpenChange={(o) => !o && setView(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Submitted code</DialogTitle>
            <DialogDescription>
              {view && <>{view.run.by} · {new Date(view.run.at).toLocaleTimeString()} · revision <code className="font-mono">{view.run.revision.slice(0, 12)}</code>{view.run.total ? ` · ${view.run.passed}/${view.run.total} tests` : ""}</>}
            </DialogDescription>
          </DialogHeader>
          <pre className="max-h-[60vh] overflow-auto rounded-lg border border-white/[0.07] bg-black/30 p-3 font-mono text-xs leading-relaxed">{view?.source}</pre>
        </DialogContent>
      </Dialog>
    </section>
  );
}

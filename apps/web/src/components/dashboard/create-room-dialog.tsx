"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Braces, FileCode2, Globe, Lock, NotebookPen, Plus, Terminal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/app/field";
import { Spinner } from "@/components/app/spinner";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const TEMPLATES = [
  { id: "javascript", icon: Braces, title: "JavaScript project", body: "A small src/ folder you can run right away." },
  { id: "python", icon: Terminal, title: "Python", body: "main.py with the standard library, runs in the browser." },
  { id: "interview", icon: NotebookPen, title: "Interview", body: "solution.js and notes, ready for a prompt and tests." },
  { id: "blank", icon: FileCode2, title: "Blank", body: "One empty file." },
] as const;

const VIS = [
  { id: "private", icon: Lock, title: "Private", body: "Only people you invite can open it." },
  { id: "public", icon: Globe, title: "Public", body: "Anyone signed in with the link can view." },
] as const;

function Choice({ selected, onSelect, icon: Icon, title, body, name }: { selected: boolean; onSelect: () => void; icon: React.ElementType; title: string; body: string; name: string }) {
  return (
    <label className={cn(
      "flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors",
      selected ? "border-primary/60 bg-brand-soft" : "border-white/[0.08] hover:border-white/20 hover:bg-white/[0.02]",
    )}>
      <input type="radio" name={name} className="sr-only" checked={selected} onChange={onSelect} />
      <span className={cn("mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg", selected ? "bg-primary text-white" : "bg-secondary text-muted-foreground")}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs leading-relaxed text-muted-foreground">{body}</span>
      </span>
    </label>
  );
}

export function CreateRoomDialog({ trigger, autoOpen }: { trigger?: React.ReactNode; autoOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // "Create a room" on the landing page links to /dashboard?new=1.
  useEffect(() => {
    if (!autoOpen || new URLSearchParams(window.location.search).get("new") !== "1") return;
    setOpen(true);
    window.history.replaceState(null, "", "/dashboard");
  }, [autoOpen]);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<(typeof TEMPLATES)[number]["id"]>("javascript");
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { room } = await api<{ room: { id: string } }>("/rooms", { method: "POST", body: { name, template, visibility } });
      router.push(`/room/${room.id}`);
    } catch (err) {
      setError(err as ApiError);
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setName(""); setError(null); setBusy(false); } }}>
      <DialogTrigger asChild>{trigger ?? <Button><Plus /> New room</Button>}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Create a room</DialogTitle>
            <DialogDescription>A room is a shared project with its own files, chat and history.</DialogDescription>
          </DialogHeader>
          <div className="my-5 grid gap-5">
            <Field label="Room name" placeholder="e.g. Pairing on the parser" value={name} onChange={(e) => setName(e.target.value)} error={error?.fields.name ?? (error && !Object.keys(error.fields).length ? error.message : undefined)} autoFocus maxLength={60} />
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-[13px] font-medium">Start from</legend>
              {TEMPLATES.map((t) => <Choice key={t.id} name="template" selected={template === t.id} onSelect={() => setTemplate(t.id)} {...t} />)}
            </fieldset>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-[13px] font-medium">Who can open it</legend>
              {VIS.map((v) => <Choice key={v.id} name="visibility" selected={visibility === v.id} onSelect={() => setVisibility(v.id)} {...v} />)}
            </fieldset>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim()}>{busy ? <Spinner label="Creating" /> : "Create room"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

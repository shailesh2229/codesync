"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, Lock, Sparkles, TextSelect } from "lucide-react";
import { languageFromName } from "@codesync/shared";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/app/markdown";
import { Spinner } from "@/components/app/spinner";
import { useWorkspace } from "./context";

interface Status { enabled: boolean; model: string | null; perHour: number }

export function AiPanel() {
  const { client, editorRef, activeFile, detail } = useWorkspace();
  const state = useStore(client.store);
  const [status, setStatus] = useState<Status | null>(null);
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ text: string; model: string; remaining: number } | null>(null);

  useEffect(() => { api<Status>("/ai/status").then(setStatus).catch(() => setStatus({ enabled: false, model: null, perHour: 0 })); }, []);

  const blockedByInterview = state.interview && state.interview.status !== "ended" && !state.interview.allowAi && detail.role !== "owner";

  const grab = () => {
    const ed = editorRef.current;
    const model = ed?.getModel();
    const sel = ed?.getSelection();
    if (!ed || !model) return toast.error("Open a file first");
    const text = sel && !sel.isEmpty() ? model.getValueInRange(sel) : model.getValue();
    setCode(text.slice(0, 12_000));
    setAnswer(null);
    setConsent(false);
    if (text.length > 12_000) toast.info("Trimmed to the first 12,000 characters");
  };

  const explain = async () => {
    if (!activeFile) return;
    setBusy(true);
    try {
      const res = await api<{ explanation: string; model: string; remaining: number }>("/ai/explain", {
        method: "POST",
        body: { roomId: detail.room.id, fileId: activeFile.id, code, language: languageFromName(activeFile.name), consent: true },
      });
      setAnswer({ text: res.explanation, model: res.model, remaining: res.remaining });
    } catch (e) { toast.error((e as ApiError).message); }
    finally { setBusy(false); }
  };

  if (!status) return <div className="grid h-full place-items-center"><Spinner /></div>;

  if (!status.enabled) {
    return (
      <Notice icon={<Bot className="size-5 text-brand" />} title="AI assistant is off">
        The server has no Claude API credentials, so no code ever leaves this machine. To turn it on, add <code className="rounded bg-white/5 px-1 font-mono">ANTHROPIC_API_KEY</code> to <code className="rounded bg-white/5 px-1 font-mono">apps/api/.env</code> and restart the API.
      </Notice>
    );
  }
  if (blockedByInterview) {
    return <Notice icon={<Lock className="size-5 text-brand" />} title="Not available during this interview">The host turned off the AI assistant for this interview.</Notice>;
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-4 p-4">
        <p className="text-xs text-muted-foreground">Select code in the editor and ask Claude to explain it. Nothing is sent until you confirm.</p>
        <Button variant="secondary" className="w-full" onClick={grab} disabled={!activeFile}><TextSelect /> Use selection{activeFile ? ` from ${activeFile.name}` : ""}</Button>
        {code && (
          <div className="space-y-3">
            <div>
              <p className="mb-1 text-xs text-muted-foreground">This exact text will be sent to {status.model}:</p>
              <pre className="max-h-48 overflow-auto rounded-lg border border-white/[0.07] bg-[#0a0c10] p-2.5 font-mono text-[11.5px] leading-relaxed">{code}</pre>
            </div>
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-[var(--color-primary)]" />
              I understand this code is sent to Anthropic for processing.
            </label>
            <Button className="w-full" onClick={explain} disabled={!consent || busy}>{busy ? <Spinner /> : <Sparkles />} Explain this code</Button>
          </div>
        )}
        {answer && (
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
            <Markdown text={answer.text} className="text-sm" />
            <p className="mt-3 text-[11px] text-muted-foreground">{answer.model} · {answer.remaining} explanations left this hour</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="max-w-xs">
        <span className="mx-auto mb-3 inline-flex size-10 items-center justify-center rounded-xl bg-brand-soft">{icon}</span>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}

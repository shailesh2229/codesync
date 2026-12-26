"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { GitCompare, History as HistoryIcon, RotateCcw, Save, ShieldAlert } from "lucide-react";
import { can, languageFromName } from "@codesync/shared";
import { api, ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { loadMonaco } from "@/lib/monaco";
import type { VersionItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/app/spinner";
import { useWorkspace } from "./context";
import { useActiveSession } from "./connection-pill";

export function HistoryPanel() {
  const { client, activeFile, detail } = useWorkspace();
  const [versions, setVersions] = useState<VersionItem[] | null>(null);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [compare, setCompare] = useState<VersionItem | null>(null);
  const [restoring, setRestoring] = useState<VersionItem | null>(null);
  const session = useActiveSession();
  const canSave = can(detail.role, "history:create");
  const canRestore = can(detail.role, "history:restore");

  const load = useCallback(async () => {
    if (!activeFile) return;
    try { setVersions((await api<{ versions: VersionItem[] }>(`/files/${activeFile.id}/versions`)).versions); }
    catch { setVersions([]); }
  }, [activeFile]);

  useEffect(() => { setVersions(null); void load(); }, [load]);
  useEffect(() => client.events.on("history:changed", ({ fileId }) => { if (fileId === activeFile?.id) void load(); }), [client, activeFile?.id, load]);

  if (!activeFile) {
    return <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">Open a file to see its saved versions.</div>;
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    try {
      // Make sure the latest keystrokes are on the server first.
      await new Promise((r) => setTimeout(r, 120));
      await api(`/files/${activeFile.id}/versions`, { method: "POST", body: { label: label.trim() } });
      setLabel("");
      toast.success("Version saved");
      await load();
    } catch (err) { toast.error((err as ApiError).message); }
    finally { setSaving(false); }
  };

  const restore = async (v: VersionItem) => {
    try {
      await api(`/files/${activeFile.id}/restore`, { method: "POST", body: { checkpointId: v.id } });
      toast.success(`Restored “${v.label}”`, { description: "A copy of the previous text was saved to history." });
    } catch (err) { toast.error((err as ApiError).message); }
    setRestoring(null);
  };

  return (
    <div className="flex h-full flex-col">
      {canSave && (
        <form onSubmit={save} className="space-y-2 border-b border-white/[0.06] p-3">
          <p className="text-xs text-muted-foreground">Save a named version of <span className="text-foreground/80">{activeFile.name}</span> to compare or restore later.</p>
          <div className="flex gap-2">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Working brute force" maxLength={80} className="h-8" aria-label="Version name" />
            <Button type="submit" size="sm" disabled={!label.trim() || saving} className="h-8"><Save /> Save</Button>
          </div>
        </form>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {versions === null ? (
          <div className="grid place-items-center p-6"><Spinner /></div>
        ) : versions.length === 0 ? (
          <div className="p-6 text-center">
            <HistoryIcon className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-2 text-sm font-medium">No saved versions</p>
            <p className="mt-1 text-xs text-muted-foreground">Edits save automatically. Named versions are checkpoints you can go back to.</p>
          </div>
        ) : (
          <ol className="relative space-y-1 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-white/[0.07]">
            {versions.map((v) => (
              <li key={v.id} className="group relative flex gap-3 rounded-lg py-2 pr-2 pl-2 hover:bg-white/[0.03]">
                <span className={`relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-panel ${v.kind === "pre-restore" ? "bg-warning" : "bg-brand"}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{v.label}</p>
                  <p className="text-xs text-muted-foreground">{v.creatorName} · {timeAgo(v.createdAt)} · {v.lines} lines</p>
                  {v.kind === "pre-restore" && <p className="mt-0.5 flex items-center gap-1 text-[11px] text-warning"><ShieldAlert className="size-3" /> Automatic backup</p>}
                  <div className="mt-1.5 flex gap-1">
                    <Button size="xs" variant="secondary" onClick={() => setCompare(v)}><GitCompare /> Compare</Button>
                    {canRestore && <Button size="xs" variant="ghost" onClick={() => setRestoring(v)}><RotateCcw /> Restore</Button>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <DiffDialog version={compare} fileName={activeFile.name} currentText={() => session?.text.toString() ?? ""} onClose={() => setCompare(null)} />

      <AlertDialog open={!!restoring} onOpenChange={(o) => !o && setRestoring(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore “{restoring?.label}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {activeFile.name} changes for everyone in the room. The current text is saved to history first, so you can undo this by restoring that backup.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => restoring && restore(restoring)}>Restore version</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DiffDialog({ version, fileName, currentText, onClose }: { version: VersionItem | null; fileName: string; currentText: () => string; onClose: () => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [same, setSame] = useState(false);
  const [mount, setMount] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!version || !mount) return;
    let disposed = false;
    let cleanup = () => {};
    setReady(false);
    Promise.all([loadMonaco(), api<{ version: { text: string } }>(`/versions/${version.id}`)]).then(([m, res]) => {
      if (disposed) return;
      const lang = languageFromName(fileName);
      const original = m.editor.createModel(res.version.text, lang);
      const modified = m.editor.createModel(currentText(), lang);
      const editor = m.editor.createDiffEditor(mount, {
        theme: "codesync", readOnly: true, originalEditable: false, automaticLayout: true, renderSideBySide: true,
        minimap: { enabled: false }, fontSize: 12.5, scrollBeyondLastLine: false, renderOverviewRuler: false,
        fontFamily: "var(--font-geist-mono), ui-monospace, Menlo, monospace",
      });
      editor.setModel({ original, modified });
      setSame(original.getValue() === modified.getValue());
      setReady(true);
      cleanup = () => { editor.dispose(); original.dispose(); modified.dispose(); };
    }).catch((e) => toast.error((e as Error).message));
    return () => { disposed = true; cleanup(); };
  }, [version, mount, fileName]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Dialog open={!!version} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[80vh] flex-col gap-3 sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Compare with “{version?.label}”</DialogTitle>
          <DialogDescription>
            Left: the saved version. Right: {fileName} as it is now.
            {ready && same && <span className="ml-1 text-success">No differences.</span>}
          </DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-white/10">
          <div ref={(el) => { host.current = el; setMount(el); }} className="absolute inset-0" />
          {!ready && <div className="absolute inset-0 grid place-items-center bg-surface"><Spinner /></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

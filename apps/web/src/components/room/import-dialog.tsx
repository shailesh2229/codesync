"use client";

import { GithubIcon as Github } from "@/components/app/github-icon";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Search } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { bytes } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/app/spinner";
import { useWorkspace } from "./context";
import { FileIcon } from "./file-icon";
import { cn } from "@/lib/utils";

interface Tree { repo: string; ref: string; truncated: boolean; files: { path: string; size: number; skip: string | null }[]; limits: { maxFiles: number; maxFileBytes: number; maxTotalBytes: number } }

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { detail } = useWorkspace();
  const [repo, setRepo] = useState("");
  const [tree, setTree] = useState<Tree | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ path: string; text: string; lines: number } | null>(null);
  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const [importing, setImporting] = useState(false);

  const reset = () => { setTree(null); setSelected(new Set()); setPreview(null); setConflicts(null); setFilter(""); };

  const load = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = repo.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
    setLoading(true);
    reset();
    try { setTree(await api<Tree>(`/github/tree?repo=${encodeURIComponent(clean)}`)); setRepo(clean); }
    catch (err) { toast.error((err as ApiError).message); }
    finally { setLoading(false); }
  };

  const visible = useMemo(() => (tree?.files ?? []).filter((f) => !filter || f.path.toLowerCase().includes(filter.toLowerCase())).slice(0, 400), [tree, filter]);
  const total = useMemo(() => (tree?.files ?? []).filter((f) => selected.has(f.path)).reduce((n, f) => n + f.size, 0), [tree, selected]);
  const limits = tree?.limits;
  const over = limits && (selected.size > limits.maxFiles || total > limits.maxTotalBytes);

  const toggle = (path: string) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(path)) next.delete(path); else next.add(path);
    return next;
  });

  const showPreview = async (path: string) => {
    try { setPreview(await api(`/github/file?repo=${encodeURIComponent(repo)}&ref=${encodeURIComponent(tree!.ref)}&path=${encodeURIComponent(path)}`)); }
    catch (err) { toast.error((err as ApiError).message); }
  };

  const doImport = async (replaceExisting = false) => {
    if (!tree) return;
    setImporting(true);
    try {
      const res = await api<{ created: string[]; replaced: string[] }>(`/rooms/${detail.room.id}/import`, {
        method: "POST", body: { repo: tree.repo, ref: tree.ref, paths: [...selected], replaceExisting },
      });
      toast.success(`Imported ${res.created.length + res.replaced.length} file${res.created.length + res.replaced.length === 1 ? "" : "s"}`, {
        description: res.replaced.length ? `${res.replaced.length} replaced; their old text is in History.` : undefined,
      });
      onOpenChange(false);
      reset();
    } catch (err) {
      const e2 = err as ApiError;
      if (e2.status === 409 && Array.isArray(e2.details?.conflicts)) setConflicts(e2.details.conflicts as string[]);
      else toast.error(e2.message);
    } finally { setImporting(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) reset(); }}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Github className="size-4" /> Import from GitHub</DialogTitle>
          <DialogDescription>Copy files from a public repository into this room. Secrets, binaries and vendored folders are skipped.</DialogDescription>
        </DialogHeader>

        <form onSubmit={load} className="flex gap-2">
          <Input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repository or a github.com URL" aria-label="Repository" autoFocus />
          <Button type="submit" disabled={!repo.trim() || loading}>{loading ? <Spinner /> : <Search />} Load</Button>
        </form>

        {preview ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <Button size="sm" variant="ghost" className="self-start" onClick={() => setPreview(null)}><ArrowLeft /> Back to files</Button>
            <p className="text-xs text-muted-foreground">{preview.path} · {preview.lines} lines{preview.lines > 400 ? " (first 400 shown)" : ""}</p>
            <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-white/[0.07] bg-[#0a0c10] p-3 font-mono text-[11.5px] leading-relaxed">{preview.text}</pre>
          </div>
        ) : tree ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{tree.repo}</span>@{tree.ref} · {tree.files.length} files{tree.truncated ? " (list truncated)" : ""}
              <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" className="ml-auto h-7 w-40 text-xs" aria-label="Filter files" />
            </div>
            <ul className="min-h-40 flex-1 overflow-y-auto rounded-lg border border-white/[0.07]">
              {visible.map((f) => (
                <li key={f.path} className={cn("flex items-center gap-2 px-3 py-1.5 text-xs hover:bg-white/[0.03]", f.skip && "opacity-45")}>
                  <input type="checkbox" checked={selected.has(f.path)} disabled={!!f.skip} onChange={() => toggle(f.path)} aria-label={`Select ${f.path}`} className="accent-[var(--color-primary)]" />
                  <FileIcon name={f.path.split("/").at(-1)!} kind="file" className="size-3.5 shrink-0" />
                  <button type="button" disabled={!!f.skip} onClick={() => showPreview(f.path)} className="min-w-0 flex-1 truncate text-left hover:underline disabled:no-underline">{f.path}</button>
                  <span className="shrink-0 text-muted-foreground">{f.skip ?? bytes(f.size)}</span>
                </li>
              ))}
              {visible.length === 0 && <li className="p-4 text-center text-xs text-muted-foreground">No files match.</li>}
            </ul>
            {conflicts && (
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs">
                <p className="font-medium text-warning">{conflicts.length} file{conflicts.length === 1 ? "" : "s"} already exist{conflicts.length === 1 ? "s" : ""} in this room</p>
                <p className="mt-1 text-muted-foreground">{conflicts.slice(0, 5).join(", ")}{conflicts.length > 5 ? "…" : ""}. Replacing saves their current text to History first.</p>
              </div>
            )}
          </div>
        ) : null}

        {tree && !preview && (
          <DialogFooter className="items-center">
            <span className={cn("mr-auto text-xs", over ? "text-destructive" : "text-muted-foreground")}>
              {selected.size}/{limits?.maxFiles} files · {bytes(total)} of {bytes(limits?.maxTotalBytes ?? 0)}
            </span>
            {conflicts ? (
              <Button onClick={() => doImport(true)} disabled={importing}>{importing && <Spinner />} Replace and import</Button>
            ) : (
              <Button onClick={() => doImport(false)} disabled={!selected.size || !!over || importing}>{importing && <Spinner />} Import {selected.size || ""} file{selected.size === 1 ? "" : "s"}</Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

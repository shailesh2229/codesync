"use client";

import { GithubIcon as Github } from "@/components/app/github-icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronRight, FilePlus2, FolderInput, FolderPlus, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { buildPaths, validateFileName, type FileSummary } from "@codesync/shared";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useStore } from "@/lib/collab/hooks";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useWorkspace } from "./context";
import { FileIcon } from "./file-icon";

type Draft = { kind: "file" | "folder"; parentId: string | null } | null;

export function FileTree() {
  const { client, activeFileId, openFile, detail, openImport } = useWorkspace();
  const state = useStore(client.store);
  const role = state.role ?? detail.role;
  const canEdit = role !== "viewer";
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState<Draft>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FileSummary | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  // Reveal the active file: expand every folder above it.
  useEffect(() => {
    if (!activeFileId) return;
    const byId = new Map(state.files.map((f) => [f.id, f]));
    const chain: string[] = [];
    let cur = byId.get(activeFileId)?.parentId ?? null;
    while (cur && !chain.includes(cur)) { chain.push(cur); cur = byId.get(cur)?.parentId ?? null; }
    if (chain.length) setExpanded((s) => (chain.every((id) => s.has(id)) ? s : new Set([...s, ...chain])));
  }, [activeFileId, state.files]);

  const children = useMemo(() => {
    const map = new Map<string | null, FileSummary[]>();
    for (const f of state.files) {
      const k = f.parentId;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(f);
    }
    for (const list of map.values()) list.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "folder" ? -1 : 1));
    return map;
  }, [state.files]);

  const paths = useMemo(() => buildPaths(state.files), [state.files]);
  const folders = useMemo(() => state.files.filter((f) => f.kind === "folder").sort((a, b) => paths.get(a.id)!.localeCompare(paths.get(b.id)!)), [state.files, paths]);

  // Who is looking at which file (other people only).
  const viewers = useMemo(() => {
    const m = new Map<string, { color: string; name: string }[]>();
    for (const p of Object.values(state.presence)) {
      if (!p.fileId || p.userId === client.me.id) continue;
      const list = m.get(p.fileId) ?? [];
      if (!list.some((x) => x.name === p.displayName)) list.push({ color: p.color, name: p.displayName });
      m.set(p.fileId, list);
    }
    return m;
  }, [state.presence, client.me.id]);

  const toggle = (id: string) => setExpanded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const startDraft = (kind: "file" | "folder", parentId: string | null) => {
    if (parentId) setExpanded((s) => new Set(s).add(parentId));
    setDraft({ kind, parentId });
  };

  const create = async (name: string) => {
    const d = draft!;
    setDraft(null);
    if (!name.trim()) return;
    try {
      const { file } = await api<{ file: FileSummary }>(`/rooms/${detail.room.id}/files`, { method: "POST", body: { name: name.trim(), kind: d.kind, parentId: d.parentId } });
      if (file.kind === "file") {
        // The tree update arrives over the socket; open as soon as it's known.
        client.store.set((s) => ({ files: s.files.some((f) => f.id === file.id) ? s.files : [...s.files, file] }));
        openFile(file.id);
      } else setExpanded((s) => new Set(s).add(file.id));
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const rename = async (f: FileSummary, name: string) => {
    setRenaming(null);
    if (!name.trim() || name === f.name) return;
    try {
      await api(`/files/${f.id}`, { method: "PATCH", body: { name: name.trim() } });
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const move = async (f: FileSummary, parentId: string | null) => {
    if (f.parentId === parentId || f.id === parentId) return;
    try {
      await api(`/files/${f.id}`, { method: "PATCH", body: { parentId } });
      if (parentId) setExpanded((s) => new Set(s).add(parentId));
      toast.success(`Moved ${f.name} to ${parentId ? paths.get(parentId) : "the root"}`);
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const remove = async (f: FileSummary) => {
    try {
      await api(`/files/${f.id}`, { method: "DELETE" });
      toast.success(`Deleted ${f.name}`);
    } catch (e) {
      toast.error((e as ApiError).message);
    }
  };

  const renderNodes = (parentId: string | null, depth: number): React.ReactNode => {
    const list = children.get(parentId) ?? [];
    return (
      <>
        {draft && draft.parentId === parentId && (
          <InlineInput depth={depth} kind={draft.kind} name="" onDone={create} placeholder={draft.kind === "file" ? "name.js" : "folder"} />
        )}
        {list.map((f) => {
          const open = expanded.has(f.id);
          const isActive = f.id === activeFileId;
          const here = viewers.get(f.id);
          if (renaming === f.id) return <InlineInput key={f.id} depth={depth} kind={f.kind} name={f.name} onDone={(n) => rename(f, n)} />;
          return (
            <div key={f.id} role="treeitem" aria-expanded={f.kind === "folder" ? open : undefined} aria-selected={isActive}>
              <div
                className={cn(
                  "group relative flex h-7 items-center gap-1.5 rounded-md pr-1 text-[13px] transition-colors",
                  isActive ? "bg-brand-soft text-foreground" : "text-foreground/80 hover:bg-white/[0.04] hover:text-foreground",
                  dragOver === f.id && "bg-primary/20 ring-1 ring-primary/50",
                )}
                style={{ paddingLeft: 8 + depth * 14 }}
                draggable={canEdit}
                onDragStart={(e) => { e.dataTransfer.setData("text/x-codesync-file", f.id); e.dataTransfer.effectAllowed = "move"; }}
                onDragOver={(e) => { if (f.kind === "folder" && e.dataTransfer.types.includes("text/x-codesync-file")) { e.preventDefault(); setDragOver(f.id); } }}
                onDragLeave={() => setDragOver((d) => (d === f.id ? null : d))}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOver(null);
                  const id = e.dataTransfer.getData("text/x-codesync-file");
                  const moving = state.files.find((x) => x.id === id);
                  if (moving && f.kind === "folder") void move(moving, f.id);
                }}
              >
                {isActive && <span className="absolute top-1 bottom-1 left-0 w-0.5 rounded-full bg-brand" aria-hidden="true" />}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left outline-none focus-visible:underline"
                  onClick={() => (f.kind === "folder" ? toggle(f.id) : openFile(f.id))}
                  onKeyDown={(e) => {
                    if (!canEdit) return;
                    if (e.key === "F2") { e.preventDefault(); setRenaming(f.id); }
                    if (e.key === "Delete" || (e.key === "Backspace" && e.metaKey)) { e.preventDefault(); setConfirmDelete(f); }
                  }}
                >
                  {f.kind === "folder" ? (
                    <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden="true" />
                  ) : <span className="w-3.5 shrink-0" />}
                  <FileIcon name={f.name} kind={f.kind} open={open} className="size-4 shrink-0" />
                  <span className="truncate">{f.name}</span>
                </button>
                {here && (
                  <span className="flex shrink-0 -space-x-1" aria-label={`Open by ${here.map((h) => h.name).join(", ")}`}>
                    {here.slice(0, 3).map((h) => <span key={h.name} className="size-2 rounded-full ring-1 ring-background" style={{ background: h.color }} title={h.name} />)}
                  </span>
                )}
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 hover:bg-white/10 hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100" aria-label={`Actions for ${f.name}`}>
                      <MoreHorizontal className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-52">
                      {f.kind === "folder" && (
                        <>
                          <DropdownMenuItem onSelect={() => startDraft("file", f.id)}><FilePlus2 /> New file here</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => startDraft("folder", f.id)}><FolderPlus /> New folder here</DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      )}
                      <DropdownMenuItem onSelect={() => setTimeout(() => setRenaming(f.id), 0)}><Pencil /> Rename <span className="ml-auto text-xs text-muted-foreground">F2</span></DropdownMenuItem>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger><FolderInput className="mr-2 size-4 text-muted-foreground" /> Move to…</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                          <DropdownMenuItem disabled={f.parentId === null} onSelect={() => move(f, null)}>/ (root)</DropdownMenuItem>
                          {folders.filter((d) => d.id !== f.id && !paths.get(d.id)!.startsWith(`${paths.get(f.id)}/`)).map((d) => (
                            <DropdownMenuItem key={d.id} disabled={f.parentId === d.id} onSelect={() => move(f, d.id)}>{paths.get(d.id)}</DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(f)}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {f.kind === "folder" && open && <div role="group">{renderNodes(f.id, depth + 1)}</div>}
            </div>
          );
        })}
      </>
    );
  };

  const deletingChildren = confirmDelete?.kind === "folder" ? state.files.filter((f) => paths.get(f.id)!.startsWith(`${paths.get(confirmDelete.id)}/`)).length : 0;

  return (
    <div className="flex h-full flex-col bg-panel">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.06] pr-1.5 pl-3">
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Files</span>
        {canEdit && (
          <div className="flex items-center">
            <IconAction label="New file" onClick={() => startDraft("file", null)}><FilePlus2 /></IconAction>
            <IconAction label="New folder" onClick={() => startDraft("folder", null)}><FolderPlus /></IconAction>
            <IconAction label="Import from GitHub" onClick={openImport}><Github /></IconAction>
          </div>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div
          role="tree"
          aria-label="Project files"
          className={cn("min-h-full p-1.5", dragOver === "root" && "bg-primary/10")}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("text/x-codesync-file")) { e.preventDefault(); setDragOver("root"); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDragOver(null); }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(null);
            const moving = state.files.find((x) => x.id === e.dataTransfer.getData("text/x-codesync-file"));
            if (moving) void move(moving, null);
          }}
        >
          {state.files.length === 0 && !draft ? (
            <div className="px-3 py-8 text-center text-xs text-muted-foreground">
              No files yet.
              {canEdit && <Button size="sm" variant="secondary" className="mt-3 w-full" onClick={() => startDraft("file", null)}><FilePlus2 /> New file</Button>}
            </div>
          ) : renderNodes(null, 0)}
        </div>
      </ScrollArea>
      {!canEdit && <p className="border-t border-white/[0.06] px-3 py-2 text-[11px] text-muted-foreground">You have view access. Files are read-only.</p>}

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {confirmDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete?.kind === "folder"
                ? `This folder and ${deletingChildren} item${deletingChildren === 1 ? "" : "s"} inside it will be removed for everyone in the room.`
                : "The file will be removed for everyone in the room, including anyone editing it right now."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => confirmDelete && remove(confirmDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground [&_svg]:size-3.5" onClick={onClick} aria-label={label}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function InlineInput({ depth, kind, name, onDone, placeholder }: { depth: number; kind: "file" | "folder"; name: string; onDone: (name: string) => void; placeholder?: string }) {
  const [value, setValue] = useState(name);
  const error = value ? validateFileName(value) : null;
  const finished = useRef(false);
  const finish = (v: string) => {
    if (finished.current) return;
    finished.current = true;
    onDone(v);
  };
  return (
    <div className="relative py-0.5" style={{ paddingLeft: 8 + depth * 14 + 18 }}>
      <div className="flex items-center gap-1.5">
        <FileIcon name={value || (kind === "file" ? "x.txt" : "")} kind={kind} className="size-4 shrink-0" />
        <input
          autoFocus
          aria-label={kind === "file" ? "File name" : "Folder name"}
          aria-invalid={Boolean(error)}
          className={cn("h-6 w-full min-w-0 rounded border bg-surface-2 px-1.5 text-[13px] outline-none", error ? "border-destructive" : "border-ring")}
          value={value}
          placeholder={placeholder}
          onFocus={(e) => {
            const dot = e.currentTarget.value.lastIndexOf(".");
            e.currentTarget.setSelectionRange(0, dot > 0 ? dot : e.currentTarget.value.length);
          }}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !error) finish(value);
            if (e.key === "Escape") finish(name);
          }}
          onBlur={() => finish(error ? name : value)}
        />
      </div>
      {error && <p className="mt-0.5 text-[11px] text-destructive">{error}</p>}
    </div>
  );
}

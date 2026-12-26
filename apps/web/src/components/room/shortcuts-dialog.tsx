"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { modKey } from "@/lib/format";

const GROUPS = (k: string, alt: string) => [
  {
    title: "Room",
    items: [
      [`${k} Enter`, "Run the current file"],
      [`${k} Shift Enter`, "Run interview tests"],
      [`${k} B`, "Toggle the file explorer"],
      [`${k} J`, "Toggle the output panel"],
      [`${k} S`, "Changes save automatically"],
      ["?", "Show this list"],
    ],
  },
  {
    title: "Editor",
    items: [
      [`${k} F`, "Find"],
      [`${k} H`, "Replace"],
      [`Shift ${alt} F`, "Format document"],
      [`${k} Z / ${k} Shift Z`, "Undo / redo your own edits"],
      [`${k} /`, "Toggle comment"],
      [`${alt} ↑ / ${alt} ↓`, "Move line up / down"],
      [`${k} D`, "Select next occurrence"],
      ["F1", "Command palette"],
    ],
  },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const k = modKey();
  const alt = k === "⌘" ? "⌥" : "Alt";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Undo and redo only affect your own changes, never a collaborator&apos;s.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {GROUPS(k, alt).map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</h3>
              <dl className="grid gap-1.5 text-sm">
                {g.items.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-3">
                    <dt className="text-foreground/80">{label}</dt>
                    <dd><kbd className="rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap">{keys}</kbd></dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

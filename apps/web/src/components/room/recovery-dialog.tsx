"use client";

import { toast } from "sonner";
import { Copy, Download } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/** Shown when a restore replaced a file while this tab still had unsent edits. */
export function RecoveryDialog({ data, fileName, onClose }: { data: { text: string; restoredFrom?: string; by?: string } | null; fileName: string; onClose: () => void }) {
  const download = () => {
    const blob = new Blob([data!.text], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${fileName}.unsaved.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <Dialog open={Boolean(data)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{fileName} was restored to another version</DialogTitle>
          <DialogDescription>
            {data?.by ?? "Someone"} restored “{data?.restoredFrom ?? "a saved version"}” while you had changes that hadn&apos;t reached the server.
            The editor now shows the restored version. Here is a copy of your text so nothing is lost.
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-80 overflow-auto rounded-lg border bg-[#0a0c10] p-3 font-mono text-xs leading-relaxed">{data?.text}</pre>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Discard my copy</Button>
          <Button variant="secondary" onClick={download}><Download /> Download</Button>
          <Button onClick={async () => { await navigator.clipboard.writeText(data!.text); toast.success("Copied your unsaved text"); onClose(); }}><Copy /> Copy to clipboard</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

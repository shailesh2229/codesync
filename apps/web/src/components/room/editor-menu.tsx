"use client";

import { Keyboard, Maximize2, Minus, Plus, Replace, Search, Settings2, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/collab/hooks";
import { editorSettings, updateEditorSettings } from "@/lib/editor-settings";
import { modKey } from "@/lib/format";
import { useWorkspace } from "./context";

/** Editor actions and per-browser preferences. */
export function EditorMenu() {
  const { editorRef, setZen, openShortcuts } = useWorkspace();
  const s = useStore(editorSettings);
  const k = modKey();
  const action = (id: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    // Let the menu close and focus return before the editor action opens its widget.
    setTimeout(() => {
      editor.focus();
      const a = editor.getAction(id);
      if (!a || !a.isSupported()) {
        if (id === "editor.action.formatDocument") toast.info("No formatter for this file type", { description: "Formatting works for JavaScript, TypeScript, JSON, HTML and CSS." });
        return;
      }
      void a.run();
    }, 0);
  };
  const size = (d: number) => updateEditorSettings({ fontSize: Math.min(22, Math.max(11, Math.round((s.fontSize + d) * 2) / 2)) });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label="Editor settings" data-testid="editor-menu"><Settings2 /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuItem onSelect={() => action("editor.action.formatDocument")}><WandSparkles /> Format document <span className="ml-auto text-xs text-muted-foreground">⇧{k === "⌘" ? "⌥" : "Alt"}F</span></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => action("actions.find")}><Search /> Find <span className="ml-auto text-xs text-muted-foreground">{k}F</span></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => action("editor.action.startFindReplaceAction")}><Replace /> Replace <span className="ml-auto text-xs text-muted-foreground">{k}H</span></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Appearance (this browser)</DropdownMenuLabel>
        <div className="flex items-center justify-between px-2 py-1 text-sm">
          <span>Font size</span>
          <span className="flex items-center gap-1">
            <Button variant="ghost" size="icon-xs" onClick={() => size(-1)} aria-label="Smaller font"><Minus /></Button>
            <span className="w-9 text-center text-xs tabular-nums" aria-live="polite">{s.fontSize}px</span>
            <Button variant="ghost" size="icon-xs" onClick={() => size(1)} aria-label="Larger font"><Plus /></Button>
          </span>
        </div>
        <DropdownMenuCheckboxItem checked={s.wordWrap} onCheckedChange={(v) => updateEditorSettings({ wordWrap: v })} onSelect={(e) => e.preventDefault()}>Word wrap</DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={s.minimap} onCheckedChange={(v) => updateEditorSettings({ minimap: v })} onSelect={(e) => e.preventDefault()}>Minimap</DropdownMenuCheckboxItem>
        <DropdownMenuRadioGroup value={s.theme} onValueChange={(v) => updateEditorSettings({ theme: v as "dark" | "light" })}>
          <DropdownMenuRadioItem value="dark" onSelect={(e) => e.preventDefault()}>Dark editor</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light" onSelect={(e) => e.preventDefault()}>Light editor</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setZen(true)}><Maximize2 /> Zen mode (full screen)</DropdownMenuItem>
        <DropdownMenuItem onSelect={openShortcuts}><Keyboard /> Keyboard shortcuts <span className="ml-auto text-xs text-muted-foreground">?</span></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

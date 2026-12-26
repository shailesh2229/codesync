"use client";

import { useStore } from "@/lib/collab/hooks";
import { languageFromName } from "@codesync/shared";
import { useWorkspace } from "./context";
import { cursorStore } from "./editor-pane";
import { RecordingNotice } from "./playback-dialog";

const LANG_LABEL: Record<string, string> = {
  javascript: "JavaScript", typescript: "TypeScript", python: "Python", html: "HTML", css: "CSS", json: "JSON", markdown: "Markdown", plaintext: "Plain text",
};

export function StatusBar() {
  const { client, activeFile, detail } = useWorkspace();
  const state = useStore(client.store);
  const cursor = useStore(cursorStore);
  const others = new Set(state.online.filter((id) => id !== client.me.id)).size;
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-white/[0.06] bg-panel px-3 text-[11.5px] text-muted-foreground" aria-label="Status">
      <span className="flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${state.conn === "connected" ? "bg-success" : state.conn === "reconnecting" || state.conn === "connecting" ? "bg-warning" : "bg-destructive"}`} aria-hidden="true" />
        {state.conn === "connected" ? "Connected" : state.conn === "reconnecting" ? `Reconnecting (attempt ${state.attempt})` : state.conn === "connecting" ? "Connecting" : "Offline"}
      </span>
      <span className="hidden sm:inline">{others === 0 ? "Only you here" : `${others} other${others === 1 ? "" : "s"} online`}</span>
      <span className="hidden md:inline-flex"><RecordingNotice on={detail.room.recordPlayback} /></span>
      <span className="ml-auto flex items-center gap-4">
        {activeFile && (
          <>
            <span className="tabular-nums">Ln {cursor.line}, Col {cursor.column}{cursor.selected ? ` (${cursor.selected} selected)` : ""}</span>
            <span className="hidden sm:inline">Spaces: 2</span>
            <span className="hidden sm:inline">UTF-8 · LF</span>
            <span>{LANG_LABEL[languageFromName(activeFile.name)] ?? "Plain text"}</span>
          </>
        )}
        <span className="hidden capitalize md:inline">{detail.role}</span>
      </span>
    </footer>
  );
}

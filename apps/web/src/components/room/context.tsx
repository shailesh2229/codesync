"use client";

import { createContext, useContext } from "react";
import type * as M from "monaco-editor";
import type { FileSummary } from "@codesync/shared";
import type { RoomClient } from "@/lib/collab/room-client";
import type { RoomDetail, User } from "@/lib/types";

export type SideTab = "chat" | "people" | "interview" | "history" | "ai";

export interface WorkspaceApi {
  client: RoomClient;
  me: User;
  detail: RoomDetail;
  refreshDetail: () => Promise<void>;
  tabs: string[];
  activeFileId: string | null;
  activeFile: FileSummary | null;
  openFile: (id: string) => void;
  closeTab: (id: string) => void;
  sideTab: SideTab | null;
  setSideTab: (t: SideTab | null) => void;
  outputOpen: boolean;
  setOutputOpen: (open: boolean) => void;
  run: (withTests?: boolean) => Promise<void>;
  running: boolean;
  editorRef: React.RefObject<M.editor.IStandaloneCodeEditor | null>;
  openShare: () => void;
  openImport: () => void;
  /** Distraction-free mode: hides the panels and goes full screen. */
  zen: boolean;
  setZen: (on: boolean) => void;
  openShortcuts: () => void;
}

export const WorkspaceContext = createContext<WorkspaceApi | null>(null);

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace outside workspace");
  return ctx;
}

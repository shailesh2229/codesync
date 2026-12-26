"use client";

import { Store } from "./collab/store";

export interface EditorSettings {
  fontSize: number;
  wordWrap: boolean;
  minimap: boolean;
  theme: "dark" | "light";
}

const KEY = "cs:editor-settings";
const DEFAULTS: EditorSettings = { fontSize: 13.5, wordWrap: false, minimap: true, theme: "dark" };

function load(): EditorSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<EditorSettings>) };
  } catch {
    return DEFAULTS;
  }
}

/** Per-browser editor preferences. */
export const editorSettings = new Store<EditorSettings>(load());

export function updateEditorSettings(patch: Partial<EditorSettings>) {
  editorSettings.set(patch);
  try { localStorage.setItem(KEY, JSON.stringify(editorSettings.get())); } catch { /* private mode */ }
}

/** Who this browser is following in the room (their file and cursor), if anyone. */
export const followStore = new Store<{ userId: string | null }>({ userId: null });

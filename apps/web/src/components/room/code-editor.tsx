"use client";

import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type * as M from "monaco-editor";
import { toast } from "sonner";
import { languageFromName, type FileSummary } from "@codesync/shared";
import { loadMonaco, type Monaco } from "@/lib/monaco";
import { MonacoBinding } from "@/lib/collab/monaco-binding";
import type { FileSession } from "@/lib/collab/file-session";
import { useStore } from "@/lib/collab/hooks";
import { Spinner } from "@/components/app/spinner";
import { useWorkspace } from "./context";
import { RecoveryDialog } from "./recovery-dialog";
import { Store } from "@/lib/collab/store";
import type { FileSessionState } from "@/lib/collab/file-session";
import { fromB64 } from "@/lib/collab/store";
import { editorSettings, followStore } from "@/lib/editor-settings";

const EMPTY_FILE = new Store<FileSessionState>({ save: "loading", readOnly: false, generation: 0, pending: 0, lastSavedAt: null, error: null });

/**
 * Hosts one Monaco editor. Each open file keeps its own model (and view state),
 * so switching tabs preserves scroll position and selection.
 */
export function CodeEditor({ file, onCursor, secondary = false }: { file: FileSummary; onCursor: (pos: { line: number; column: number; selected: number }) => void; secondary?: boolean }) {
  const { client, editorRef: sharedRef } = useWorkspace();
  // The split (secondary) pane has its own editor; Run and the menus act on the primary one.
  const ownRef = useRef<M.editor.IStandaloneCodeEditor | null>(null);
  const editorRef = secondary ? ownRef : sharedRef;
  const room = useStore(client.store);
  const settings = useStore(editorSettings);
  const follow = useStore(followStore);
  const host = useRef<HTMLDivElement>(null);
  const [monaco, setMonaco] = useState<Monaco | null>(null);
  const [failed, setFailed] = useState(false);
  const models = useRef(new Map<string, M.editor.ITextModel>());
  const viewStates = useRef(new Map<string, M.editor.ICodeEditorViewState | null>());
  const bindingRef = useRef<MonacoBinding | null>(null);
  const currentFile = useRef<string | null>(null);
  const [session, setSession] = useState<FileSession | null>(null);
  const [generation, setGeneration] = useState(0);
  const [recovery, setRecovery] = useState<{ text: string; restoredFrom?: string; by?: string } | null>(null);

  // Load Monaco and create the editor once.
  useEffect(() => {
    let disposed = false;
    loadMonaco().then((m) => {
      if (disposed || !host.current) return;
      const prefs = editorSettings.get();
      const editor = m.editor.create(host.current, {
        theme: prefs.theme === "light" ? "codesync-light" : "codesync",
        automaticLayout: true,
        fontFamily: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: prefs.fontSize,
        lineHeight: Math.round(prefs.fontSize * 1.63),
        fontLigatures: true,
        wordWrap: prefs.wordWrap ? "on" : "off",
        minimap: { enabled: prefs.minimap && window.innerWidth >= 900, scale: 1, renderCharacters: false, maxColumn: 80 },
        lineNumbersMinChars: window.innerWidth < 640 ? 3 : 5,
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: "smooth",
        cursorSmoothCaretAnimation: "on",
        renderLineHighlight: "all",
        padding: { top: 18, bottom: 18 },
        tabSize: 2,
        bracketPairColorization: { enabled: true },
        guides: { bracketPairs: "active", indentation: true },
        stickyScroll: { enabled: true },
        fixedOverflowWidgets: true,
        model: null,
        ariaLabel: "Code editor",
      });
      editorRef.current = editor;
      setMonaco(m);
    }).catch(() => setFailed(true));
    return () => {
      disposed = true;
      bindingRef.current?.destroy();
      editorRef.current?.dispose();
      editorRef.current = null;
      for (const model of models.current.values()) model.dispose();
      models.current.clear();
    };
  }, [editorRef]);

  // Open (or reuse) the session for the active file.
  useEffect(() => {
    setSession(client.openFile(file));
  }, [client, file.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rebind when a restore starts a new generation.
  useEffect(() => {
    if (!session) return;
    const offDoc = session.events.on("doc", () => setGeneration((g) => g + 1));
    const offRebound = session.events.on("rebound", ({ previousText, restoredFrom, by }) => {
      if (previousText !== null) setRecovery({ text: previousText, restoredFrom, by });
      else if (restoredFrom) toast.info(`${by ?? "Someone"} restored ${file.name}`, { description: `Now showing “${restoredFrom}”.` });
    });
    return () => { offDoc(); offRebound(); };
  }, [session, file.name]);

  const fileState = useStore(session?.store ?? EMPTY_FILE);
  const readOnly = fileState.readOnly;

  // Attach the editor to this file's model and binding.
  useEffect(() => {
    const editor = editorRef.current;
    if (!monaco || !editor || !session) return;
    const prev = currentFile.current;
    if (prev && prev !== file.id) viewStates.current.set(prev, editor.saveViewState());

    let model = models.current.get(file.id);
    const lang = languageFromName(file.name);
    if (!model || model.isDisposed()) {
      model = monaco.editor.createModel("", lang, monaco.Uri.parse(`inmemory://codesync/${secondary ? "split/" : ""}${file.id}/${encodeURIComponent(file.name)}`));
      model.setEOL(monaco.editor.EndOfLineSequence.LF);
      models.current.set(file.id, model);
    } else if (model.getLanguageId() !== lang) {
      monaco.editor.setModelLanguage(model, lang);
    }

    bindingRef.current?.destroy();
    editor.setModel(model);
    const binding = new MonacoBinding(monaco, session.text, model, editor);
    session.setLocalOrigin(binding);
    bindingRef.current = binding;
    currentFile.current = file.id;
    const vs = viewStates.current.get(file.id);
    if (vs) editor.restoreViewState(vs);
    if (!secondary) editor.focus();

    // Undo/redo only revert this person's edits (Yjs UndoManager with tracked origin).
    const undo = editor.addAction({ id: "cs.undo", label: "Undo", keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ], run: () => { session.undo.undo(); } });
    const redo = editor.addAction({
      id: "cs.redo", label: "Redo",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY],
      run: () => { session.undo.redo(); },
    });

    const sendPresence = () => {
      const p = binding.localPresence();
      client.sendPresence({ fileId: file.id, anchor: p?.anchor ?? null, head: p?.head ?? null });
      const pos = editor.getPosition();
      const sel = editor.getSelection();
      if (pos) onCursor({ line: pos.lineNumber, column: pos.column, selected: sel ? model!.getValueInRange(sel).length : 0 });
    };
    const d1 = editor.onDidChangeCursorSelection(sendPresence);
    const d2 = editor.onDidFocusEditorText(sendPresence);
    sendPresence();

    // "Typing" lasts a moment after the last keystroke.
    let typingTimer: ReturnType<typeof setTimeout> | null = null;
    const typed = () => {
      if (editor.getRawOptions().readOnly) return;
      if (!typingTimer) client.sendPresence({ typing: true });
      else clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { typingTimer = null; client.sendPresence({ typing: false }); }, 1500);
    };
    const d3 = editor.onKeyDown((e) => {
      const k = e.browserEvent.key;
      if (!e.ctrlKey && !e.metaKey && (k.length === 1 || k === "Backspace" || k === "Delete" || k === "Enter" || k === "Tab")) typed();
    });
    const d4 = editor.onDidPaste(typed);
    // Clicking or typing takes back control from "follow".
    const stopFollow = () => { if (followStore.get().userId) followStore.set({ userId: null }); };
    const d5 = editor.onMouseDown(stopFollow);
    const d6 = editor.onKeyDown(stopFollow);

    return () => {
      d1.dispose();
      d2.dispose();
      d3.dispose();
      d4.dispose();
      d5.dispose();
      d6.dispose();
      if (typingTimer) { clearTimeout(typingTimer); client.sendPresence({ typing: false }); }
      undo.dispose();
      redo.dispose();
    };
  }, [monaco, session, file.id, file.name, generation, client, editorRef]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly, readOnlyMessage: { value: "You have view access in this room. Ask the owner for editor access to make changes." } });
  }, [readOnly, editorRef, monaco]);

  // Draw collaborators who are in this file; cursors in other files disappear.
  useEffect(() => {
    const binding = bindingRef.current;
    if (!binding || !session) return;
    const peers = Object.values(room.presence).filter((p) => p.fileId === file.id && p.userId !== client.me.id);
    const draw = () => binding.renderRemote(peers);
    draw();
    // Positions shift as the text changes.
    const onUpdate = () => requestAnimationFrame(draw);
    session.doc.on("update", onUpdate);
    return () => session.doc.off("update", onUpdate);
  }, [room.presence, file.id, session, generation, client.me.id]);

  // Apply editor preferences as they change.
  useEffect(() => {
    const editor = editorRef.current;
    if (!monaco || !editor) return;
    editor.updateOptions({
      fontSize: settings.fontSize,
      lineHeight: Math.round(settings.fontSize * 1.63),
      wordWrap: settings.wordWrap ? "on" : "off",
      minimap: { enabled: settings.minimap && window.innerWidth >= 900 },
    });
    monaco.editor.setTheme(settings.theme === "light" ? "codesync-light" : "codesync");
  }, [settings, monaco, editorRef]);

  // Following someone: keep their cursor in view.
  useEffect(() => {
    const editor = editorRef.current;
    if (!follow.userId || !editor || !session) return;
    const p = Object.values(room.presence).find((x) => x.userId === follow.userId);
    if (!p || p.fileId !== file.id || !p.head) return;
    try {
      const abs = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(fromB64(p.head)), session.doc);
      const model = editor.getModel();
      if (abs && model) editor.revealPositionInCenterIfOutsideViewport(model.getPositionAt(abs.index), 0);
    } catch { /* stale position */ }
  }, [follow.userId, room.presence, file.id, session, editorRef]);

  // Free models for tabs that were closed.
  useEffect(() => {
    return () => {
      /* models are disposed with the editor */
    };
  }, []);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0" data-testid="editor" />
      {!monaco && !failed && (
        <div className="absolute inset-0 grid place-items-center bg-surface text-sm text-muted-foreground">
          <span className="flex items-center gap-2"><Spinner className="text-brand" /> Loading editor…</span>
        </div>
      )}
      {failed && <div className="absolute inset-0 grid place-items-center bg-surface text-sm text-destructive">The editor failed to load. Refresh the page.</div>}
      <RecoveryDialog data={recovery} fileName={file.name} onClose={() => setRecovery(null)} />
    </div>
  );
}

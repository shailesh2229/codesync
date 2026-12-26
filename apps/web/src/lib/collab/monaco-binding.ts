import * as Y from "yjs";
import type * as M from "monaco-editor";
import type { RemotePresence } from "./room-client";
import { fromB64, toB64 } from "./store";
import { REMOTE } from "./file-session";

type Monaco = typeof M;

/**
 * Two-way binding between a Y.Text and a Monaco model.
 * - Local edits become one Yjs transaction tagged with this binding as origin,
 *   so the UndoManager only reverts the local person's changes.
 * - Remote edits are applied to the model while preserving every local selection
 *   through Yjs relative positions.
 */
export class MonacoBinding {
  private applyingRemote = false;
  /** Local selections captured before a transaction, while model and Y.Text still match. */
  private savedSelections: ReturnType<MonacoBinding["captureSelections"]> = null;
  private disposers: (() => void)[] = [];
  private remoteDecorations: M.editor.IEditorDecorationsCollection;

  constructor(
    private monaco: Monaco,
    readonly ytext: Y.Text,
    readonly model: M.editor.ITextModel,
    private editor: M.editor.ICodeEditor,
  ) {
    this.remoteDecorations = editor.createDecorationsCollection();
    const doc = ytext.doc!;

    // Initialise the model from the shared text.
    const current = ytext.toString();
    if (model.getValue() !== current) {
      this.applyingRemote = true;
      model.setValue(current);
      this.applyingRemote = false;
    }
    // Offsets are shared with Y.Text, so the model must keep LF line endings.
    // setValue can reset them (an empty value picks the platform default).
    this.ensureLF();

    // Remote changes are already in the Y.Text when the observer runs, but not yet in
    // the model, so selections must be captured before the transaction starts.
    const beforeAll = () => {
      this.savedSelections = this.model.getValueLength() === ytext.length ? this.captureSelections() : null;
    };
    doc.on("beforeAllTransactions", beforeAll);
    this.disposers.push(() => doc.off("beforeAllTransactions", beforeAll));

    const observer = (event: Y.YTextEvent, tr: Y.Transaction) => {
      if (tr.origin === this) return;
      this.applyingRemote = true;
      try {
        const selections = this.savedSelections;
        this.ensureLF();
        // Apply the delta op by op; `index` always refers to the current model text.
        let index = 0;
        for (const op of event.delta) {
          if (op.retain !== undefined) {
            index += op.retain;
          } else if (op.insert !== undefined) {
            const pos = model.getPositionAt(index);
            const text = typeof op.insert === "string" ? op.insert : "";
            model.applyEdits([{ range: new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), text }]);
            index += text.length;
          } else if (op.delete !== undefined) {
            const start = model.getPositionAt(index);
            const end = model.getPositionAt(index + op.delete);
            model.applyEdits([{ range: new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column), text: "" }]);
          }
        }
        this.restoreSelections(selections);
      } finally {
        this.applyingRemote = false;
      }
    };
    ytext.observe(observer);
    this.disposers.push(() => ytext.unobserve(observer));

    const sub = model.onDidChangeContent((e) => {
      if (this.applyingRemote) return;
      doc.transact(() => {
        const changes = [...e.changes].sort((a, b) => b.rangeOffset - a.rangeOffset);
        for (const c of changes) {
          if (c.rangeLength) ytext.delete(c.rangeOffset, c.rangeLength);
          if (c.text) ytext.insert(c.rangeOffset, c.text);
        }
      }, this);
    });
    this.disposers.push(() => sub.dispose());
  }

  private ensureLF() {
    if (this.model.getEOL() === "\n") return;
    const prev = this.applyingRemote;
    this.applyingRemote = true;
    try {
      this.model.setEOL(this.monaco.editor.EndOfLineSequence.LF);
    } finally {
      this.applyingRemote = prev;
    }
  }

  private captureSelections() {
    if (this.editor.getModel() !== this.model) return null;
    const sels = this.editor.getSelections() ?? [];
    // A caret sticks to the character before it (assoc -1), so text someone else
    // inserts at the same spot lands after the caret and each person's typing stays
    // contiguous. A selection's start sticks to the selected text instead.
    return sels.map((s) => ({
      anchor: Y.createRelativePositionFromTypeIndex(this.ytext, this.model.getOffsetAt(s.getStartPosition()), s.isEmpty() ? -1 : 0),
      head: Y.createRelativePositionFromTypeIndex(this.ytext, this.model.getOffsetAt(s.getEndPosition()), -1),
      dir: s.getDirection(),
    }));
  }

  private restoreSelections(saved: ReturnType<MonacoBinding["captureSelections"]>) {
    if (!saved || this.editor.getModel() !== this.model) return;
    const doc = this.ytext.doc!;
    const next = saved.map(({ anchor, head, dir }) => {
      const a = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
      const h = Y.createAbsolutePositionFromRelativePosition(head, doc);
      if (!a || !h) return null;
      const start = this.model.getPositionAt(a.index);
      const end = this.model.getPositionAt(h.index);
      return this.monaco.Selection.createWithDirection(start.lineNumber, start.column, end.lineNumber, end.column, dir);
    }).filter(Boolean) as M.Selection[];
    if (next.length) this.editor.setSelections(next);
  }

  /** Encodes the local selection as base64 Yjs relative positions for presence. */
  localPresence(): { anchor: string; head: string } | null {
    const sel = this.editor.getSelection();
    if (!sel || this.editor.getModel() !== this.model) return null;
    const anchorPos = sel.getSelectionStart ? sel.getSelectionStart() : sel.getStartPosition();
    const headPos = sel.getPosition();
    const anchor = Y.createRelativePositionFromTypeIndex(this.ytext, this.model.getOffsetAt(anchorPos), sel.isEmpty() ? -1 : 0);
    const head = Y.createRelativePositionFromTypeIndex(this.ytext, this.model.getOffsetAt(headPos), -1);
    return { anchor: toB64(Y.encodeRelativePosition(anchor)), head: toB64(Y.encodeRelativePosition(head)) };
  }

  /** Draws carets, selections and name labels for collaborators in this file. */
  renderRemote(peers: RemotePresence[]) {
    if (this.editor.getModel() !== this.model) return;
    const doc = this.ytext.doc!;
    const decorations: M.editor.IModelDeltaDecoration[] = [];
    for (const p of peers) {
      if (!p.anchor || !p.head) continue;
      let a: Y.AbsolutePosition | null = null;
      let h: Y.AbsolutePosition | null = null;
      try {
        a = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(fromB64(p.anchor)), doc);
        h = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(fromB64(p.head)), doc);
      } catch {
        continue;
      }
      if (!a || !h) continue;
      const cls = ensurePeerStyle(p.userId, p.color, p.displayName);
      const start = this.model.getPositionAt(Math.min(a.index, h.index));
      const end = this.model.getPositionAt(Math.max(a.index, h.index));
      const headPos = this.model.getPositionAt(h.index);
      if (a.index !== h.index) {
        decorations.push({
          range: new this.monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
          options: { className: `cs-remote-selection ${cls}`, stickiness: 1 },
        });
      }
      decorations.push({
        range: new this.monaco.Range(headPos.lineNumber, headPos.column, headPos.lineNumber, headPos.column),
        options: {
          beforeContentClassName: `cs-remote-caret ${cls} ${cls}-label`,
          stickiness: 1,
          hoverMessage: { value: p.displayName },
        },
      });
    }
    this.remoteDecorations.set(decorations);
  }

  destroy() {
    this.remoteDecorations.clear();
    for (const d of this.disposers) d();
    this.disposers = [];
  }
}

const styled = new Map<string, string>();

/** Injects one CSS rule set per collaborator (color and name label). */
function ensurePeerStyle(userId: string, color: string, name: string) {
  const key = `${userId}|${color}|${name}`;
  const cls = `cs-peer-${userId.replace(/[^a-zA-Z0-9]/g, "")}`;
  if (styled.get(cls) === key) return cls;
  styled.set(cls, key);
  let el = document.getElementById(`style-${cls}`) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = `style-${cls}`;
    document.head.appendChild(el);
  }
  const safeName = name.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ").slice(0, 40);
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : "#a597ff";
  el.textContent = `.${cls}{--cs-color:${safeColor}}
.${cls}-label::after{content:"${safeName}";position:absolute;top:-1.35em;left:-2px;padding:0 5px;border-radius:3px 3px 3px 0;background:${safeColor};color:#0b0d12;font:600 10px/1.45 var(--font-geist-sans),system-ui,sans-serif;white-space:nowrap;pointer-events:none;z-index:10;opacity:.95}`;
  return cls;
}

export { REMOTE };

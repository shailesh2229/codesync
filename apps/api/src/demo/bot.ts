import * as Y from "yjs";
import { colorFor } from "@codesync/shared";
import type { Db } from "../lib/db.js";
import { TEXT_KEY, type DocManager } from "../collab/docs.js";
import type { Realtime } from "../collab/realtime.js";
import { log } from "../lib/log.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");

/**
 * A scripted demo participant. It edits through the same journal as people do
 * (DocManager.applyUpdate), so its changes sync, persist, and replay like any other.
 */
export class DemoBot {
  private docsByFile = new Map<string, { doc: Y.Doc; generation: number }>();
  stopped = false;

  constructor(
    private db: Db,
    private docs: DocManager,
    private rt: () => Realtime | null,
    readonly roomId: string,
    readonly user: { id: string; displayName: string },
  ) {}

  stop() {
    this.stopped = true;
    this.rt()?.setVirtualPresence(this.roomId, null, this.user.id);
  }

  private presence(fileId: string | null, pos: Y.RelativePosition | null, typing = false) {
    if (this.stopped) return;
    const encoded = pos ? b64(Y.encodeRelativePosition(pos)) : null;
    this.rt()?.setVirtualPresence(this.roomId, {
      userId: this.user.id, displayName: this.user.displayName, color: colorFor(this.user.id),
      fileId, anchor: encoded, head: encoded, typing,
    });
  }

  /** Brings the bot's copy of the file up to date with the server's live document. */
  private async local(fileId: string) {
    const live = await this.docs.get(fileId);
    let mine = this.docsByFile.get(fileId);
    if (!mine || mine.generation !== live.generation) {
      mine = { doc: new Y.Doc(), generation: live.generation };
      this.docsByFile.set(fileId, mine);
    }
    Y.applyUpdate(mine.doc, Y.encodeStateAsUpdate(live.doc, Y.encodeStateVector(mine.doc)));
    return mine;
  }

  async say(text: string) {
    if (this.stopped) return;
    await this.rt()?.postMessage(this.roomId, this.user, text);
  }

  /** Shows the bot's cursor in a file without editing it. */
  async look(path: string) {
    const fileId = await this.fileId(path);
    if (fileId) this.presence(fileId, null);
  }

  private async fileId(path: string) {
    const parts = path.split("/");
    let parentId: string | null = null;
    let id: string | null = null;
    for (const name of parts) {
      const f: { id: string } | null = await this.db.file.findFirst({ where: { roomId: this.roomId, parentId, name, deletedAt: null }, select: { id: true } });
      if (!f) return null;
      id = f.id;
      parentId = f.id;
    }
    return id;
  }

  /**
   * Types text into a file a few characters at a time. `at` is "end", or a
   * marker string to insert after (falls back to the end).
   */
  async type(path: string, text: string, opts: { at?: "end" | { after: string }; cps?: number } = {}) {
    const fileId = await this.fileId(path);
    if (!fileId || this.stopped) return;
    const cps = opts.cps ?? 55;
    let { doc, generation } = await this.local(fileId);
    let ytext = doc.getText(TEXT_KEY);
    const current = ytext.toString();
    let index = current.length;
    if (opts.at && opts.at !== "end") {
      const i = current.indexOf(opts.at.after);
      if (i >= 0) index = i + opts.at.after.length;
    }
    let cursor = Y.createRelativePositionFromTypeIndex(ytext, index);

    let i = 0;
    while (i < text.length && !this.stopped) {
      // Whole words at a time reads like real typing; newlines get a short pause.
      const m = /^(\s*\S+|\s+)/.exec(text.slice(i));
      const chunk = (m?.[0] ?? text.slice(i)).slice(0, 12);
      i += chunk.length;
      try {
        ({ doc, generation } = await this.local(fileId));
        ytext = doc.getText(TEXT_KEY);
        const abs = Y.createAbsolutePositionFromRelativePosition(cursor, doc);
        const at = Math.min(abs?.index ?? ytext.length, ytext.length);
        const before = Y.encodeStateVector(doc);
        ytext.insert(at, chunk);
        const update = Y.encodeStateAsUpdate(doc, before);
        const changeId = `bot-${this.user.id.slice(-6)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        const result = await this.docs.applyUpdate({ fileId, generation, changeId, update, authorId: this.user.id });
        this.rt()?.relayFileUpdate({ fileId, generation, update, seq: result.seq, authorId: this.user.id });
        cursor = Y.createRelativePositionFromTypeIndex(ytext, at + chunk.length);
        this.presence(fileId, cursor, true);
      } catch (e) {
        // A restore or deletion mid-script: stop typing in this file rather than fight it.
        log("warn", "demo bot edit skipped", { roomId: this.roomId, error: (e as Error).message });
        return;
      }
      const pause = (chunk.length / cps) * 1000 + (chunk.includes("\n") ? 160 : 0) + Math.random() * 60;
      await sleep(pause);
    }
    this.presence(fileId, cursor, false);
  }

  wait(ms: number) {
    return this.stopped ? Promise.resolve() : sleep(ms);
  }
}

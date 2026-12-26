import type { Metadata } from "next";
import Link from "next/link";
import { ProsePage, Section } from "@/components/landing/prose-page";

export const metadata: Metadata = { title: "Documentation · CodeSync" };

const TOC = [
  ["start", "Getting started"], ["rooms", "Rooms, roles and invites"], ["editing", "Editing together"], ["running", "Running code"],
  ["interviews", "Interview mode"], ["history", "Versions and playback"], ["shortcuts", "Keyboard shortcuts"], ["self-host", "Self-hosting"],
];

export default function DocsPage() {
  return (
    <ProsePage eyebrow="Documentation" title="Using CodeSync" intro="Everything you need to pair, teach or interview in a shared editor.">
      <nav aria-label="On this page" className="rounded-2xl border border-white/[0.08] bg-surface/60 p-5">
        <p className="mb-2 text-sm font-medium">On this page</p>
        <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
          {TOC.map(([id, label]) => <li key={id}><a href={`#${id}`} className="text-foreground/75 hover:text-foreground">{label}</a></li>)}
        </ul>
      </nav>

      <Section id="start" title="Getting started">
        <p>The fastest way in is the <Link href="/demo">live demo</Link>: pick a scenario and a temporary room opens with a scripted participant. No account is needed.</p>
        <p>To keep your work, <Link href="/register">create an account</Link> (or choose <em>Save your work</em> from a guest session), then create a room from the dashboard. Templates give you a small JavaScript project, a Python file, an interview setup or a blank file.</p>
      </Section>

      <Section id="rooms" title="Rooms, roles and invites">
        <ul>
          <li><strong>Owner</strong>: everything, including invites, roles, interview hosting and deleting the room.</li>
          <li><strong>Editor</strong>: edit files, run code, chat, save and restore versions.</li>
          <li><strong>Viewer</strong>: read files, follow along and chat. Viewers can&apos;t edit or run code.</li>
        </ul>
        <p>Invite links carry their token in the URL fragment, so it never reaches server logs. Each link has a role, an expiry and an optional use limit, and can be revoked. People without an account can join as a guest for 24 hours.</p>
      </Section>

      <Section id="editing" title="Editing together">
        <p>Edits merge with a CRDT (Yjs), so two people typing in the same line both keep their text. Cursors and selections of everyone in the same file are shown with their name.</p>
        <p>The status bar shows the connection: <em>Connected</em>, <em>Saving changes</em>, <em>All changes saved</em>, <em>Offline</em>, <em>Reconnecting</em> or <em>Syncing changes</em>. Offline edits are kept in your browser and sent when you reconnect.</p>
      </Section>

      <Section id="running" title="Running code">
        <p>Press <code>Ctrl/⌘ + Enter</code> to run the open <code>.js</code> or <code>.py</code> file. Everyone in the room sees the output and the exact revision it ran.</p>
        <p>By default code runs in the browser of the person who pressed Run, inside an opaque-origin iframe and a Web Worker. A Content Security Policy blocks network access (Python can load only its own runtime files), and runs stop after 5 seconds or 64 KB of output. This protects your CodeSync session, but it is not a substitute for server isolation: for untrusted code on shared infrastructure, configure the Piston runner (<code>PISTON_URL</code>).</p>
      </Section>

      <Section id="interviews" title="Interview mode">
        <p>The owner creates an interview from the question library (easy, medium or hard) or writes a custom prompt and tests. Some tests can be hidden from the candidate. The countdown is kept by the server, so refreshing never resets it, and the host can pause, resume or end it.</p>
        <p>During an interview AI help is off unless the host allows it, and the host can turn running code off. Private notes are only visible to the interviewer. When it ends, the host sees a summary with every submission and can export a PDF report.</p>
      </Section>

      <Section id="history" title="Versions and playback">
        <p>Save a named version at any time, compare it with the current file, and restore it. Restoring makes a safety copy first, and anyone with unsent changes gets a copy of their text.</p>
        <p>When playback recording is on (the default, shown to everyone in the room), the edit history is kept so you can replay how a file evolved, at 1×, 2× or 4×.</p>
      </Section>

      <Section id="shortcuts" title="Keyboard shortcuts">
        <ul>
          <li><code>Ctrl/⌘ + Enter</code>: run the current file</li>
          <li><code>Ctrl/⌘ + Shift + Enter</code>: run interview tests</li>
          <li><code>Ctrl/⌘ + S</code>: save a version</li>
          <li><code>Ctrl/⌘ + B</code>: toggle the file explorer</li>
          <li><code>Ctrl/⌘ + F</code> and <code>Ctrl/⌘ + H</code>: find and replace</li>
          <li><code>Shift + Alt + F</code>: format document</li>
          <li><code>?</code>: show all shortcuts in a room</li>
        </ul>
      </Section>

      <Section id="self-host" title="Self-hosting">
        <p>CodeSync is a Next.js web app and an Express + Socket.IO API backed by PostgreSQL. The repository README covers local setup, environment variables, Docker, backups and the API and WebSocket event reference.</p>
      </Section>
    </ProsePage>
  );
}

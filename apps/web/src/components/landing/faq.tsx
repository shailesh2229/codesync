import { ChevronDown } from "lucide-react";

const FAQS = [
  { q: "Do I need an account to try it?", a: "No. The live demo creates a temporary guest session and a private room that is deleted after two hours. Invite links also offer \"Continue as guest\". Create an account any time to keep your rooms." },
  { q: "What happens if two people type at the same place?", a: "Both edits are kept. CodeSync uses a CRDT (Yjs), so concurrent edits merge into the same text on every screen without locking or overwriting each other." },
  { q: "What if my connection drops?", a: "Keep typing. Changes are stored in your browser and sent when you reconnect; the server de-duplicates retries. The status bar shows when changes are offline, syncing or saved." },
  { q: "How is code executed, and is it isolated?", a: "By default, the person who presses Run executes the code in their own browser: an opaque-origin iframe and a Web Worker with network access blocked by a Content Security Policy, plus time and output limits. It can't read CodeSync cookies or pages. For untrusted code on a shared server, configure the Piston runner for container isolation." },
  { q: "Can a candidate see hidden tests in interview mode?", a: "No. Hidden test inputs and expected outputs are only sent to the interviewer. Candidates see that hidden tests exist and whether they passed." },
  { q: "Is the session recorded?", a: "Rooms keep an edit history for version restore and, when the owner leaves playback on, for replaying how code evolved. Everyone in the room sees a notice when playback recording is on, and the owner can turn it off." },
  { q: "Where is my data stored?", a: "In the PostgreSQL database of whoever runs the server. Room files, chat and versions stay there until the room is deleted. See the privacy page for details." },
];

export function Faq() {
  return (
    <div className="mx-auto grid max-w-3xl gap-3">
      {FAQS.map(({ q, a }) => (
        <details key={q} className="group rounded-2xl border border-white/[0.08] bg-surface/60 px-5 py-4 open:bg-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
            {q}
            <ChevronDown className="size-4 shrink-0 text-foreground/60 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="mt-3 text-sm leading-relaxed text-foreground/72">{a}</p>
        </details>
      ))}
    </div>
  );
}

"use client";

import SpotlightCard from "@/components/bits/SpotlightCard";
import { History, KeyRound, MousePointer2, PlayCircle, ShieldCheck, Timer } from "lucide-react";

const FEATURES = [
  { icon: MousePointer2, title: "Live cursors and selections", body: "See who is where. Cursors are anchored to the text, so they stay put when someone inserts a line above you." },
  { icon: ShieldCheck, title: "Nothing acknowledged is lost", body: "Every edit is written to a durable journal before it is confirmed. Restart the server and every saved keystroke is still there." },
  { icon: KeyRound, title: "Private rooms, real roles", body: "Invite editors or viewers with expiring, revocable links. Viewers can read and chat but never change code." },
  { icon: PlayCircle, title: "Run JavaScript and Python", body: "Each run freezes the exact revision and executes in a sandboxed browser worker with network access blocked and hard time and output limits." },
  { icon: History, title: "Versions you can trust", body: "Name a checkpoint, compare it side by side, and restore with a safety copy. Stale tabs rebind instead of overwriting." },
  { icon: Timer, title: "Interview mode", body: "Share a prompt, a server-owned countdown and test cases. The host controls the clock, running code and AI help." },
];

export function Features() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {FEATURES.map(({ icon: Icon, title, body }) => (
        <SpotlightCard
          key={title}
          className="!rounded-2xl !p-6"
          spotlightColor="#8f80ff"
          intensity={0.12}
          borderGlow={0.5}
          style={{ ["--spotlight-card-surface" as string]: "#10131a", ["--spotlight-card-border" as string]: "rgba(255,255,255,0.07)" }}
        >
          <div className="mb-4 inline-flex size-10 items-center justify-center rounded-xl border border-white/10 bg-brand-soft">
            <Icon className="size-5 text-brand" aria-hidden="true" />
          </div>
          <h3 className="mb-1.5 font-semibold tracking-tight">{title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
        </SpotlightCard>
      ))}
    </div>
  );
}

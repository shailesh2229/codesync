import type { Metadata } from "next";
import { ProsePage, Section } from "@/components/landing/prose-page";

export const metadata: Metadata = { title: "Privacy · CodeSync" };

export default function PrivacyPage() {
  return (
    <ProsePage eyebrow="Privacy" title="What CodeSync stores, and why" intro="This describes the software's behaviour. Whoever runs a CodeSync server is responsible for how they operate it.">
      <Section title="Account data">
        <p>Your email, display name and a password hash (Argon2id). Sessions are random tokens stored only as a SHA-256 digest; the cookie is HttpOnly. If you sign in with GitHub, your GitHub user id is stored to link the account.</p>
        <p>Guest and demo sessions have no real email address and are deleted, with the rooms they own, when they expire.</p>
      </Section>
      <Section title="Room content">
        <p>Files, the edit journal, versions, chat messages, run results and interview notes are stored in PostgreSQL until the room is deleted. Demo rooms are deleted after two hours.</p>
        <p>When playback recording is on, the full edit history is kept for replay for a limited period (14 days by default) and then compacted. Everyone in the room sees a notice while recording is on, and the room owner can turn it off.</p>
      </Section>
      <Section title="Code execution">
        <p>By default code runs in the browser of whoever pressed Run, without network access. If the server is configured with a Piston runner, code is sent to that service instead.</p>
      </Section>
      <Section title="AI assistant">
        <p>The AI assistant is off unless the server operator configures it. When on, it sends only the code and question you confirm in the preview to Anthropic&apos;s API, and it is off during interviews unless the interviewer allows it.</p>
      </Section>
      <Section title="Cookies and tracking">
        <p>CodeSync sets one session cookie and, during GitHub sign-in, a short-lived state cookie. There are no analytics or advertising trackers. Your browser keeps an offline copy of open files (IndexedDB), cleared when you sign out.</p>
      </Section>
    </ProsePage>
  );
}

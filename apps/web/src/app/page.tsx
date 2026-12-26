import Link from "next/link";
import { ArrowRight, Database, MonitorSmartphone, Radio, Server } from "lucide-react";
import { HeroBackground } from "@/components/landing/hero-background";
import { HeroTitle } from "@/components/landing/hero-title";
import { LiveEditorDemo } from "@/components/landing/live-editor";
import { Features } from "@/components/landing/features";
import { Languages } from "@/components/landing/languages";
import { Walkthrough } from "@/components/landing/walkthrough";
import { Faq } from "@/components/landing/faq";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "@/components/landing/site-footer";
import { HeroActions } from "@/components/landing/nav-actions";

const FLOW = [
  { icon: MonitorSmartphone, title: "You type", body: "Monaco applies the edit instantly. Yjs turns it into a tiny binary update with a unique change id." },
  { icon: Radio, title: "It travels", body: "The update goes over an authenticated Socket.IO channel. The server checks your role and the size limit." },
  { icon: Database, title: "It's saved", body: "The server appends it to the PostgreSQL journal, then acknowledges it. Retries are de-duplicated by change id." },
  { icon: Server, title: "Everyone converges", body: "Peers merge the update, even out of order. Reconnecting clients exchange state vectors and send only what's missing." },
];

export default function Home() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <SiteHeader />

      <main className="flex-1">
        <section className="relative isolate px-5 pt-20 pb-16 sm:pt-28">
          <HeroBackground />
          <div className="mx-auto max-w-3xl text-center">
            <Link href="#interviews" className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1 text-xs text-foreground/85 backdrop-blur transition-colors hover:border-white/25 hover:text-foreground">
              <span className="rounded-full bg-brand px-1.5 py-0.5 font-semibold text-white">New</span>
              <span className="sm:hidden">Interview mode with hidden tests</span>
              <span className="hidden sm:inline">Interview mode with hidden tests and a server-owned clock</span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
            <HeroTitle />
            <p className="mx-auto mt-6 max-w-xl text-pretty text-[17px] leading-relaxed text-foreground/78">
              Code together, run programs, share ideas and conduct technical interviews in one collaborative workspace.
              Invite anyone with a link and start building instantly.
            </p>
            <div className="mt-9"><HeroActions /></div>
            <p className="mt-4 text-xs text-foreground/65">No sign-up needed for the demo</p>
          </div>
        </section>

        <section id="try" aria-labelledby="try-title" className="scroll-mt-20 px-5 pb-20">
          <div className="mx-auto mb-6 max-w-5xl text-center">
            <h2 id="try-title" className="text-sm font-medium text-brand">Try it right here</h2>
            <p className="mt-1 text-sm text-foreground/65">Two editors, two copies of the document, merged live in your browser. Type in either side, or go offline and reconnect.</p>
          </div>
          <LiveEditorDemo />
        </section>

        <section id="features" className="scroll-mt-20 px-5 py-20">
          <div className="mx-auto max-w-6xl">
            <div className="mb-10 max-w-2xl">
              <p className="mb-2 text-sm font-medium text-brand">Built for pairing</p>
              <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Everything two developers need, nothing that gets in the way.</h2>
            </div>
            <Features />
          </div>
        </section>

        <section id="how" className="scroll-mt-20 border-y border-white/[0.06] bg-surface/60 px-5 py-20">
          <div className="mx-auto max-w-6xl">
            <div className="mb-12 max-w-2xl">
              <p className="mb-2 text-sm font-medium text-brand">How sync works</p>
              <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Conflict-free by design.</h2>
              <p className="mt-3 text-foreground/72">CodeSync uses a CRDT (Yjs), so people can edit independently and still end up with the same text — even when updates arrive in a different order.</p>
            </div>
            <ol className="grid gap-4 md:grid-cols-4">
              {FLOW.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="relative rounded-2xl border border-white/[0.07] bg-background/60 p-5">
                  <div className="mb-4 flex items-center justify-between">
                    <span className="inline-flex size-9 items-center justify-center rounded-lg bg-brand-soft"><Icon className="size-4.5 text-brand" aria-hidden="true" /></span>
                    <span className="font-mono text-xs text-muted-foreground">0{i + 1}</span>
                  </div>
                  <h3 className="mb-1.5 font-semibold">{title}</h3>
                  <p className="text-sm leading-relaxed text-foreground/70">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="languages" className="scroll-mt-20 px-5 py-20">
          <div className="mx-auto max-w-6xl">
            <div className="mb-10 max-w-2xl">
              <p className="mb-2 text-sm font-medium text-brand">Supported languages</p>
              <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Run JavaScript and Python. Edit everything else.</h2>
            </div>
            <Languages />
          </div>
        </section>

        <section id="interviews" className="scroll-mt-20 border-y border-white/[0.06] bg-surface/60 px-5 py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-medium text-brand">Interview mode</p>
              <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Run a fair technical interview in one link.</h2>
              <ul className="mt-6 space-y-3 text-foreground/75">
                {[
                  "Share a prompt and test cases, then start a countdown the server keeps — refreshing never resets it.",
                  "Pause, resume or end from the host controls. Decide whether running code and AI help are allowed.",
                  "Each run records the exact revision tested, so results never drift from the code.",
                  "Finish with a summary: best and latest test score, runs and time used.",
                ].map((t) => (
                  <li key={t} className="flex gap-3"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />{t}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-surface p-6">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Two Sum · Host view</p>
                  <p className="font-mono text-3xl font-semibold tabular-nums tracking-tight">24:13</p>
                </div>
                <span className="rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">Running</span>
              </div>
              <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full w-[54%] rounded-full bg-gradient-to-r from-primary to-info" /></div>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[["4/4", "Best score"], ["7", "Runs"], ["21m", "Time used"]].map(([v, l]) => (
                  <div key={l} className="rounded-xl bg-white/[0.03] p-3"><p className="text-lg font-semibold">{v}</p><p className="text-xs text-muted-foreground">{l}</p></div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="walkthrough" className="scroll-mt-20 px-5 py-20">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <p className="mb-2 text-sm font-medium text-brand">Walkthrough</p>
            <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">See a full session in under two minutes.</h2>
          </div>
          <Walkthrough />
        </section>

        <section id="faq" className="scroll-mt-20 px-5 pb-20">
          <div className="mx-auto mb-10 max-w-2xl text-center">
            <p className="mb-2 text-sm font-medium text-brand">FAQ</p>
            <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Questions, answered.</h2>
          </div>
          <Faq />
        </section>

        <section className="px-5 pb-24">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-[#191a3a] via-[#12141f] to-[#0e1a26] px-8 py-14 text-center">
            <div className="bg-grid absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" aria-hidden="true" />
            <h2 className="relative text-balance text-3xl font-semibold tracking-tight">Your next pairing session starts with a link.</h2>
            <p className="relative mx-auto mt-3 max-w-lg text-foreground/72">Try the demo in one click, or create a room and invite a teammate as an editor or viewer.</p>
            <div className="relative mt-8"><HeroActions /></div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

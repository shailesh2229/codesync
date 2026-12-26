"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, Clock3, Radio, ShieldCheck, Timer, Users } from "lucide-react";
import SpotlightCard from "@/components/bits/SpotlightCard";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/app/spinner";
import { useAuth } from "@/lib/auth";
import { ApiError } from "@/lib/api";
import { DEMO_COPY, startDemo } from "@/lib/demo";
import type { DemoScenario } from "@/lib/types";

const ICONS: Record<DemoScenario, typeof Users> = { collab: Users, interview: Timer, viewer: Eye };
const ORDER: DemoScenario[] = ["collab", "interview", "viewer"];

export default function DemoPage() {
  const router = useRouter();
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState<DemoScenario | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async (scenario: DemoScenario) => {
    setBusy(scenario);
    setError(null);
    try {
      const res = await startDemo(scenario);
      setUser(res.user);
      router.push(`/room/${res.roomId}`);
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(null);
    }
  };

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_45%_at_50%_0%,rgba(124,108,242,0.22),transparent_70%)]" aria-hidden="true" />
      <header className="relative mx-auto flex h-16 max-w-6xl items-center px-5">
        <Logo />
        <div className="ml-auto flex items-center gap-2 text-sm">
          {user && !user.isGuest ? (
            <Button asChild size="sm" variant="ghost"><Link href="/dashboard">Your rooms</Link></Button>
          ) : (
            <Button asChild size="sm" variant="ghost"><Link href="/register">Create an account</Link></Button>
          )}
        </div>
      </header>

      <main className="relative mx-auto max-w-6xl px-5 pt-10 pb-20 sm:pt-16">
        <div className="mx-auto max-w-2xl text-center">
          <p className="mb-3 text-sm font-medium text-brand">Live demo · no sign-up</p>
          <h1 className="text-balance text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">Pick a scenario and start in one click.</h1>
          <p className="mx-auto mt-4 max-w-xl text-pretty text-[17px] leading-relaxed text-foreground/75">
            Each demo opens a private, temporary room with real sync, code execution and chat. A scripted participant joins so you can see
            collaboration with one browser tab.
          </p>
        </div>

        <p
          className="mx-auto mt-8 flex max-w-2xl items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-foreground/80"
          data-testid="demo-recording-notice"
        >
          <Radio className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
          <span>
            <strong className="font-medium text-foreground">Demo sessions are recorded for playback.</strong>{" "}
            Every edit is kept so the session can be replayed, and everything is deleted with the room after 2 hours.
            Please don&apos;t type personal information.
          </span>
        </p>

        {error && <p role="alert" className="mx-auto mt-8 max-w-xl rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-center text-sm">{error}</p>}

        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {ORDER.map((s) => {
            const copy = DEMO_COPY[s];
            const Icon = ICONS[s];
            return (
              <SpotlightCard
                key={s}
                className="!flex !flex-col !rounded-2xl !p-6"
                spotlightColor="#8f80ff"
                intensity={0.14}
                borderGlow={0.5}
                style={{ ["--spotlight-card-surface" as string]: "#10131a", ["--spotlight-card-border" as string]: "rgba(255,255,255,0.08)" }}
              >
                <div className="mb-5 flex items-center justify-between">
                  <span className="inline-flex size-11 items-center justify-center rounded-xl border border-white/10 bg-brand-soft">
                    <Icon className="size-5 text-brand" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-foreground/70">{copy.role}</span>
                </div>
                <h2 className="text-xl font-semibold tracking-tight">{copy.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-foreground/70">{copy.summary}</p>
                <ul className="mt-5 mb-6 space-y-2 text-sm text-foreground/80">
                  {copy.points.map((p) => (
                    <li key={p} className="flex gap-2.5"><span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />{p}</li>
                  ))}
                </ul>
                <Button className="mt-auto h-10" onClick={() => start(s)} disabled={busy !== null} data-testid={`demo-${s}`}>
                  {busy === s ? <Spinner label="Creating your room" /> : <>Start demo <ArrowRight className="size-4" /></>}
                </Button>
              </SpotlightCard>
            );
          })}
        </div>

        <div className="mx-auto mt-10 flex max-w-3xl flex-col items-center justify-center gap-x-8 gap-y-3 text-sm text-foreground/65 sm:flex-row">
          <span className="inline-flex items-center gap-2"><Clock3 className="size-4" aria-hidden="true" /> Demo rooms are deleted after 2 hours</span>
          <span className="inline-flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden="true" /> Each visitor gets their own isolated room</span>
        </div>
      </main>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu } from "lucide-react";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { GithubIcon } from "@/components/app/github-icon";
import { REPO_URL } from "@/lib/config";
import { NavActions } from "./nav-actions";

const LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how", label: "How it works" },
  { href: "/#languages", label: "Languages" },
  { href: "/#interviews", label: "Interviews" },
  { href: "/#faq", label: "FAQ" },
  { href: "/docs", label: "Docs" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-background/75 backdrop-blur-xl">
      <nav className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5" aria-label="Main">
        <Logo />
        <div className="hidden items-center gap-5 text-sm text-foreground/70 lg:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="transition-colors hover:text-foreground">{l.label}</Link>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {REPO_URL && (
            <Button asChild variant="ghost" size="icon" className="hidden size-9 sm:inline-flex">
              <a href={REPO_URL} target="_blank" rel="noreferrer" aria-label="Source code on GitHub"><GithubIcon className="size-4" /></a>
            </Button>
          )}
          <div className="hidden sm:block"><NavActions /></div>
          <Button variant="ghost" size="icon" className="size-9 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open}>
            <Menu className="size-5" />
          </Button>
        </div>
      </nav>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-[86vw] max-w-sm border-white/10 bg-panel">
          <SheetHeader><SheetTitle className="text-left">Menu</SheetTitle></SheetHeader>
          <div className="grid gap-1 px-4">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-[15px] text-foreground/85 hover:bg-white/5">{l.label}</Link>
            ))}
            {REPO_URL && <a href={REPO_URL} target="_blank" rel="noreferrer" className="rounded-lg px-3 py-2.5 text-[15px] text-foreground/85 hover:bg-white/5">Source on GitHub</a>}
          </div>
          <div className="mt-4 grid gap-2 border-t border-white/[0.06] px-4 pt-5">
            <Button asChild className="h-10"><Link href="/demo" onClick={() => setOpen(false)}>Try live demo</Link></Button>
            <NavActions stacked onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

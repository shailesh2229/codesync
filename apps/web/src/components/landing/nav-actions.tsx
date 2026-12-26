"use client";

import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function NavActions({ stacked, onNavigate }: { stacked?: boolean; onNavigate?: () => void }) {
  const { user, loading } = useAuth();
  if (loading) return <div className={stacked ? "h-10" : "h-9 w-40"} aria-hidden="true" />;
  if (user && !user.isGuest)
    return (
      <Button asChild size={stacked ? "default" : "sm"} variant={stacked ? "secondary" : "default"} className={cn(stacked && "h-10")}>
        <Link href="/dashboard" onClick={onNavigate}>Open dashboard <ArrowRight className="size-4" /></Link>
      </Button>
    );
  return (
    <div className={cn("flex gap-2", stacked ? "flex-col" : "items-center")}>
      <Button asChild size={stacked ? "default" : "sm"} variant={stacked ? "secondary" : "ghost"} className={cn(stacked && "h-10")}>
        <Link href="/login" onClick={onNavigate}>Sign in</Link>
      </Button>
      <Button asChild size={stacked ? "default" : "sm"} variant={stacked ? "outline" : "default"} className={cn(stacked && "h-10")}>
        <Link href="/register" onClick={onNavigate}>Get started</Link>
      </Button>
    </div>
  );
}

export function HeroActions() {
  const { user } = useAuth();
  return (
    <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
      <Button asChild size="lg" className="h-11 px-5 text-[15px] shadow-[0_8px_30px_-8px_rgba(124,108,242,0.8)]" data-testid="hero-demo">
        <Link href="/demo"><Sparkles className="size-4" /> Try live demo</Link>
      </Button>
      <Button asChild size="lg" variant="outline" className="h-11 border-white/15 bg-white/[0.04] px-5 text-[15px]">
        <Link href={user && !user.isGuest ? "/dashboard?new=1" : "/register"}>Create a room <ArrowRight className="size-4" /></Link>
      </Button>
    </div>
  );
}

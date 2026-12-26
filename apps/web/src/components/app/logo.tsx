import Link from "next/link";
import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <defs>
        <linearGradient id="cs-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a597ff" />
          <stop offset="1" stopColor="#5cb8ff" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#141822" stroke="url(#cs-g)" strokeOpacity=".55" />
      <path d="M12.5 10.5 7 16l5.5 5.5" fill="none" stroke="url(#cs-g)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19.5 10.5 25 16l-5.5 5.5" fill="none" stroke="url(#cs-g)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="16" r="1.9" fill="#3ccf91" />
    </svg>
  );
}

export function Logo({ href = "/", className, compact }: { href?: string; className?: string; compact?: boolean }) {
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2 rounded-md font-semibold tracking-tight", className)} aria-label="CodeSync home">
      <LogoMark className="transition-transform duration-300 group-hover:rotate-[-6deg]" />
      {!compact && <span className="text-[15px]">CodeSync</span>}
    </Link>
  );
}

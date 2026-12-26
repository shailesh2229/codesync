"use client";

import { useState } from "react";
import Link from "next/link";
import { PlayCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WALKTHROUGH_URL } from "@/lib/config";

/** A short screen recording of the product; falls back to the live demo if the file is missing. */
export function Walkthrough() {
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative mx-auto max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-[#0d1017] shadow-[0_40px_120px_-40px_rgba(124,108,242,0.4)]">
      {failed ? (
        <div className="grid aspect-video place-items-center p-8 text-center">
          <div>
            <PlayCircle className="mx-auto mb-3 size-10 text-brand" aria-hidden="true" />
            <p className="font-medium">The walkthrough video isn&apos;t available here.</p>
            <p className="mt-1 text-sm text-foreground/65">The live demo shows the same flow in about a minute.</p>
            <Button asChild className="mt-5"><Link href="/demo">Try the live demo</Link></Button>
          </div>
        </div>
      ) : (
        <video
          className="aspect-video w-full"
          src={WALKTHROUGH_URL}
          controls
          muted
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
          aria-label="Walkthrough: starting a demo, editing together, running code and an interview"
        />
      )}
    </div>
  );
}

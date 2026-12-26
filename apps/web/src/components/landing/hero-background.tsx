"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

// WebGL is client-only and lazy-loaded; the gradient below is the static fallback.
const Aurora = dynamic(() => import("@/components/bits/Aurora"), { ssr: false });

export function HeroBackground() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 640px)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gl = (() => {
      try {
        return Boolean(document.createElement("canvas").getContext("webgl2"));
      } catch {
        return false;
      }
    })();
    setEnabled(gl && !narrow && !reduce);
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_0%,rgba(124,108,242,0.28),transparent_70%)]" />
      {enabled && (
        <div className="absolute inset-x-0 top-0 h-[560px] opacity-80">
          <Aurora colorStops={["#4b3fd1", "#5cb8ff", "#7c6cf2"]} amplitude={0.9} blend={0.55} speed={0.6} glow={0.5} brightness={0.85} mouseInteraction={false} />
        </div>
      )}
      <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_70%)]" />
      <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-b from-transparent to-background" />
    </div>
  );
}

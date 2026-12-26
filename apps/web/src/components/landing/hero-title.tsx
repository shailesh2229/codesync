"use client";

import BlurText from "@/components/bits/BlurText";

export function HeroTitle() {
  return (
    <h1 className="text-balance text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
      <BlurText text="Write code together," animateBy="words" delay={90} trigger="load" className="justify-center" />
      <span className="block bg-gradient-to-r from-[#c4bbff] via-[#a597ff] to-[#5cb8ff] bg-clip-text pb-1 text-transparent">
        <BlurText text="in real time." animateBy="words" delay={90} trigger="load" className="justify-center" />
      </span>
    </h1>
  );
}

import { SiteHeader } from "./site-header";
import { SiteFooter } from "./site-footer";

/** Layout for simple text pages (docs, privacy, contact). */
export function ProsePage({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 sm:py-20">
        <p className="mb-2 text-sm font-medium text-brand">{eyebrow}</p>
        <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {intro && <p className="mt-4 text-[17px] leading-relaxed text-foreground/75">{intro}</p>}
        <div className="prose-page mt-10 grid gap-10">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="mb-3 text-xl font-semibold tracking-tight">{title}</h2>
      <div className="grid gap-3 text-[15px] leading-relaxed text-foreground/78 [&_code]:rounded [&_code]:bg-white/[0.07] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_li]:ml-5 [&_li]:list-disc [&_a]:text-brand [&_a]:underline-offset-2 hover:[&_a]:underline">
        {children}
      </div>
    </section>
  );
}

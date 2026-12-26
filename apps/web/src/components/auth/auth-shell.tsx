import { Logo } from "@/components/app/logo";
import { CheckCircle2 } from "lucide-react";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Logo />
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-sm text-muted-foreground">{footer}</div>}
        </main>
      </div>
      <aside className="relative hidden overflow-hidden border-l border-white/[0.06] bg-surface lg:block" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_70%_20%,rgba(124,108,242,0.25),transparent_70%),radial-gradient(50%_50%_at_20%_90%,rgba(92,184,255,0.12),transparent_70%)]" />
        <div className="bg-grid absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="relative flex h-full flex-col justify-center px-14">
          <div className="max-w-md rounded-2xl border border-white/10 bg-background/70 p-6 shadow-2xl backdrop-blur">
            <div className="mb-4 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="size-2 rounded-full bg-success" /> 2 people editing <span className="font-mono">src/main.js</span>
            </div>
            <pre className="font-mono text-[12.5px] leading-6 text-[#d6deeb]">
              <span className="text-[#c792ea]">export function</span> <span className="text-[#82aaff]">merge</span>(a, b) {"{"}{"\n"}
              {"  "}<span className="text-[#c792ea]">return</span> [...a, ...b].<span className="text-[#82aaff]">sort</span>();<span className="ml-0.5 inline-block h-4 translate-y-0.5 border-l-2 border-[#38bdf8]" />{"\n"}
              {"}"}
            </pre>
          </div>
          <ul className="mt-10 space-y-3 text-sm text-muted-foreground">
            {["Live cursors that stay anchored to the text", "Autosave to a durable journal, with reconnect recovery", "Roles, expiring invites and named versions"].map((t) => (
              <li key={t} className="flex items-center gap-2.5"><CheckCircle2 className="size-4 text-brand" />{t}</li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

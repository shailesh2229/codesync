const RUNS = [
  { name: "JavaScript", ext: ".js · .mjs", how: "Runs in a sandboxed browser worker on the runner's machine.", color: "#f7df1e" },
  { name: "Python 3.14", ext: ".py", how: "Runs on a self-hosted Pyodide (WebAssembly) runtime with the standard library.", color: "#4b8bbe" },
];

const EDIT = ["TypeScript", "HTML", "CSS", "JSON", "Markdown", "Go", "Rust", "Java", "C / C++", "C#", "Ruby", "PHP", "SQL", "YAML", "Shell", "Kotlin", "Swift"];

export function Languages() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <div className="grid gap-4 sm:grid-cols-2">
        {RUNS.map((l) => (
          <div key={l.name} className="rounded-2xl border border-white/[0.08] bg-surface/70 p-5">
            <div className="mb-4 flex items-center justify-between">
              <span className="inline-flex size-10 items-center justify-center rounded-xl font-mono text-sm font-bold text-black" style={{ background: l.color }} aria-hidden="true">
                {l.name === "JavaScript" ? "JS" : "Py"}
              </span>
              <span className="rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">Edit + run</span>
            </div>
            <h3 className="font-semibold">{l.name} <span className="font-mono text-xs font-normal text-foreground/55">{l.ext}</span></h3>
            <p className="mt-1.5 text-sm leading-relaxed text-foreground/70">{l.how}</p>
          </div>
        ))}
        <p className="text-sm leading-relaxed text-foreground/60 sm:col-span-2">
          Code runs without network access, with time and output limits. A server-side runner (Piston) can be configured instead for stronger,
          container-level isolation.
        </p>
      </div>
      <div className="rounded-2xl border border-white/[0.08] bg-surface/70 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-semibold">Edit together in any language</h3>
          <span className="rounded-full border border-white/12 px-2 py-0.5 text-[11px] text-foreground/70">Syntax highlighting</span>
        </div>
        <ul className="flex flex-wrap gap-2">
          {EDIT.map((l) => (
            <li key={l} className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-sm text-foreground/80">{l}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-foreground/60">Every file syncs, versions and exports the same way; only JavaScript and Python files run.</p>
      </div>
    </div>
  );
}

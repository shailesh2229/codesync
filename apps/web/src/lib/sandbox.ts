/**
 * Browser execution sandbox used when no managed execution provider is configured.
 *
 * Isolation layers:
 *  1. An <iframe sandbox="allow-scripts"> without allow-same-origin gives an opaque
 *     origin: no access to CodeSync cookies, storage or the page DOM.
 *  2. A Content-Security-Policy with connect-src 'none' blocks fetch, XHR and
 *     WebSockets (inherited by the blob worker).
 *  3. Code runs in a Web Worker (a classic worker that import()s the code as an ES
 *     module; Chrome blocks module workers from blob URLs in opaque origins). The
 *     parent removes the iframe at the wall-clock
 *     limit, which terminates the worker even in an infinite loop.
 *  4. Output is capped by bytes before it leaves the worker.
 */

export interface SandboxJob {
  runId: string;
  source: string;
  functionName: string;
  tests: { id: string; input: string }[];
  /** "javascript" (default) or "python" (self-hosted Pyodide). */
  language?: string;
  /** loadMs: extra time to start a runtime (Python) before the wall clock starts. */
  limits: { wallClockMs: number; outputBytes: number; loadMs?: number };
}

export interface SandboxResult {
  runId: string;
  status: "succeeded" | "failed" | "timed_out";
  stdout: string;
  stderr: string;
  durationMs: number;
  actuals: { id: string; actual?: string; error?: string }[];
}

const WORKER = String.raw`
let limit = 65536, used = 0, cut = false;
const out = { stdout: "", stderr: "" };
const fmt = (v) => {
  if (typeof v === "string") return v;
  if (v instanceof Error) return v.stack || (v.name + ": " + v.message);
  if (typeof v === "function") return "[Function " + (v.name || "anonymous") + "]";
  if (typeof v === "bigint") return v + "n";
  if (typeof v === "symbol" || v === undefined) return String(v);
  try {
    const seen = new WeakSet();
    return JSON.stringify(v, (k, x) => {
      if (typeof x === "bigint") return x + "n";
      if (x instanceof Map) return { "Map": [...x.entries()] };
      if (x instanceof Set) return { "Set": [...x.values()] };
      if (x && typeof x === "object") { if (seen.has(x)) return "[Circular]"; seen.add(x); }
      return x;
    });
  } catch { return String(v); }
};
const write = (stream, args) => {
  if (cut) return;
  const line = args.map(fmt).join(" ") + "\n";
  used += line.length;
  if (used > limit) { cut = true; out[stream] += line.slice(0, Math.max(0, line.length - (used - limit))) + "\n… output truncated\n"; return; }
  out[stream] += line;
};
console.log = console.info = console.debug = (...a) => write("stdout", a);
console.warn = console.error = (...a) => write("stderr", a);
console.table = (d) => write("stdout", [d]);
self.addEventListener("error", (e) => { write("stderr", [e.error || e.message]); e.preventDefault(); });
self.addEventListener("unhandledrejection", (e) => { write("stderr", ["Uncaught (in promise)", e.reason]); e.preventDefault(); });
const describe = (err) => {
  if (!err) return "Unknown error";
  const msg = (err.name ? err.name + ": " : "") + (err.message || String(err));
  return msg;
};
self.onmessage = async (e) => {
  const { source, tests, outputBytes, fnName } = e.data;
  limit = outputBytes;
  const t0 = performance.now();
  let status = "succeeded";
  try {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    await import(url);
    URL.revokeObjectURL(url);
  } catch (err) {
    status = "failed";
    write("stderr", [describe(err)]);
  }
  const actuals = [];
  if (tests.length) {
    const fn = self.__codesync_fn;
    for (const t of tests) {
      try {
        if (typeof fn !== "function") throw new Error("Function " + fnName + " is not defined in this file");
        const args = JSON.parse(t.input);
        const result = await fn(...(Array.isArray(args) ? args : [args]));
        actuals.push({ id: t.id, actual: JSON.stringify(result === undefined ? null : result) });
      } catch (err) {
        actuals.push({ id: t.id, error: describe(err) });
      }
    }
  }
  // Let pending microtasks and short timers flush their output.
  await new Promise((r) => setTimeout(r, 30));
  self.postMessage({ type: "done", status, stdout: out.stdout, stderr: out.stderr, durationMs: Math.round(performance.now() - t0), actuals });
};
`;


const PY_WORKER = String.raw`
let limit = 65536, used = 0, cut = false;
const out = { stdout: "", stderr: "" };
const write = (stream, text) => {
  if (cut) return;
  used += text.length;
  if (used > limit) { cut = true; out[stream] += text.slice(0, Math.max(0, text.length - (used - limit))) + "\n… output truncated\n"; return; }
  out[stream] += text;
};
const HARNESS = ` + "`" + String.raw`
import json, sys, traceback
def __cs_run(source, tests, fn_name):
    ns = {"__name__": "__main__"}
    status = "succeeded"
    try:
        exec(compile(source, "main.py", "exec"), ns)
    except SystemExit as e:
        if e.code not in (None, 0):
            status = "failed"
            print(f"SystemExit: {e.code}", file=sys.stderr)
    except BaseException as e:
        status = "failed"
        traceback.print_exception(type(e), e, e.__traceback__.tb_next)
    actuals = []
    for t in json.loads(tests):
        try:
            fn = ns.get(fn_name)
            if not callable(fn):
                raise NameError(f"Function {fn_name} is not defined in this file")
            args = json.loads(t["input"])
            if not isinstance(args, list):
                args = [args]
            actuals.append({"id": t["id"], "actual": json.dumps(fn(*args))})
        except Exception as e:
            actuals.append({"id": t["id"], "error": f"{type(e).__name__}: {e}"})
    sys.stdout.flush()
    sys.stderr.flush()
    return json.dumps({"status": status, "actuals": actuals})
` + "`" + String.raw`;
self.onmessage = async (e) => {
  const { source, tests, outputBytes, fnName, base } = e.data;
  limit = outputBytes;
  let py;
  try {
    importScripts(base + "pyodide.js");
    py = await loadPyodide({ indexURL: base, fullStdLib: false });
    py.setStdout({ batched: (s) => write("stdout", s + "\n") });
    py.setStderr({ batched: (s) => write("stderr", s + "\n") });
    py.setStdin({ stdin: () => undefined });
  } catch (err) {
    self.postMessage({ type: "done", status: "failed", stdout: "", stderr: "Could not start Python: " + (err && err.message || err), durationMs: 0, actuals: [] });
    return;
  }
  self.postMessage({ type: "started" });
  const t0 = performance.now();
  let status = "succeeded", actuals = [];
  try {
    py.runPython(HARNESS);
    const res = JSON.parse(py.globals.get("__cs_run")(source, JSON.stringify(tests), fnName || "solve"));
    status = res.status;
    actuals = res.actuals;
  } catch (err) {
    status = "failed";
    write("stderr", String(err && err.message || err) + "\n");
  }
  self.postMessage({ type: "done", status, stdout: out.stdout, stderr: out.stderr, durationMs: Math.round(performance.now() - t0), actuals });
};
`;

const frame = (python: boolean, base: string) => `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="${
  python
    // Python may load only the self-hosted runtime files, nothing else.
    ? `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${base}; worker-src blob:; connect-src ${base}; img-src 'none'; style-src 'none'`
    : "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'"
}">
</head><body><script>
const WORKER = ${JSON.stringify(python ? PY_WORKER : WORKER)};
const BASE = ${JSON.stringify(base)};
window.addEventListener("message", (e) => {
  if (e.source !== parent) return;
  const job = e.data;
  let w;
  try {
    w = new Worker(URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })));
  } catch (err) {
    parent.postMessage({ type: "done", status: "failed", stdout: "", stderr: "Sandbox unavailable: " + err.message, durationMs: 0, actuals: [] }, "*");
    return;
  }
  w.onmessage = (m) => parent.postMessage(m.data, "*");
  w.onerror = (err) => { err.preventDefault(); parent.postMessage({ type: "done", status: "failed", stdout: "", stderr: String(err.message || "Worker error"), durationMs: 0, actuals: [] }, "*"); };
  w.postMessage({ source: job.source, tests: job.tests, outputBytes: job.outputBytes, fnName: job.functionName, base: BASE });
});
parent.postMessage({ type: "ready" }, "*");
</script></body></html>`;

const active = new Map<string, () => void>();

export function runInSandbox(job: SandboxJob): Promise<SandboxResult> {
  return new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.title = "Code sandbox";
    iframe.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;";
    const python = job.language === "python";
    iframe.srcdoc = frame(python, `${window.location.origin}/pyodide/`);
    let started = performance.now();
    let settled = false;

    const finish = (r: Omit<SandboxResult, "runId">) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ runId: job.runId, ...r });
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow) return;
      const data = e.data as { type: string } & Omit<SandboxResult, "runId">;
      if (data.type === "started") {
        // The runtime finished loading; the wall clock starts now.
        started = performance.now();
        clearTimeout(timer);
        timer = setTimeout(onTimeout, job.limits.wallClockMs);
      } else if (data.type === "ready") {
        iframe.contentWindow?.postMessage({ source: job.source, tests: job.tests, outputBytes: job.limits.outputBytes, functionName: job.functionName }, "*");
      } else if (data.type === "done") {
        finish({ status: data.status, stdout: String(data.stdout ?? ""), stderr: String(data.stderr ?? ""), durationMs: Number(data.durationMs) || 0, actuals: Array.isArray(data.actuals) ? data.actuals : [] });
      }
    };
    const onTimeout = () => {
      finish({
        status: "timed_out", stdout: "", stderr: `Stopped after ${job.limits.wallClockMs / 1000}s (time limit). Check for an infinite loop.`,
        durationMs: Math.round(performance.now() - started), actuals: [],
      });
    };
    // Python gets extra time to load before its wall clock starts.
    let timer = setTimeout(onTimeout, job.limits.wallClockMs + (python ? job.limits.loadMs ?? 45_000 : 0));
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.remove(); // terminates the worker
      active.delete(job.runId);
    };
    active.set(job.runId, () => {
      settled = true;
      cleanup();
    });
    window.addEventListener("message", onMessage);
    document.body.appendChild(iframe);
  });
}

export function cancelSandbox(runId: string) {
  active.get(runId)?.();
}

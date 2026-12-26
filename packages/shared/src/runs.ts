export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "timed_out" | "cancelled";
export const TERMINAL_RUN_STATUSES: readonly RunStatus[] = ["succeeded", "failed", "timed_out", "cancelled"];

const RUN_TRANSITIONS: Record<RunStatus, readonly RunStatus[]> = {
  queued: ["running", "cancelled", "failed"],
  running: ["succeeded", "failed", "timed_out", "cancelled"],
  succeeded: [],
  failed: [],
  timed_out: [],
  cancelled: [],
};

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  return RUN_TRANSITIONS[from].includes(to);
}

export interface TestCase { id: string; name: string; input: string; expected: string; hidden?: boolean }
export interface TestResult { id: string; name: string; passed: boolean; actual: string; expected: string; error?: string; hidden?: boolean }

export const RUN_LIMITS = {
  wallClockMs: 5_000,
  outputBytes: 64 * 1024,
  sourceBytes: 200 * 1024,
  perUserPerMinute: 20,
} as const;

/** Truncates output to the configured byte budget, appending a marker. */
export function limitOutput(text: string, maxBytes: number = RUN_LIMITS.outputBytes): { text: string; truncated: boolean } {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= maxBytes) return { text, truncated: false };
  const cut = new TextDecoder().decode(bytes.slice(0, maxBytes)).replace(/�$/, "");
  return { text: `${cut}\n… output truncated at ${Math.round(maxBytes / 1024)} KB`, truncated: true };
}

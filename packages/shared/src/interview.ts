export type InterviewStatus = "draft" | "running" | "paused" | "ended";

export interface InterviewClock {
  status: InterviewStatus;
  durationMs: number;
  /** Absolute deadline while running. */
  deadline: string | Date | null;
  /** Remaining time captured when paused. */
  remainingMs: number | null;
}

/** Remaining milliseconds according to the authoritative server clock values. */
export function remainingMs(clock: InterviewClock, now: number = Date.now()): number {
  switch (clock.status) {
    case "draft":
      return clock.durationMs;
    case "paused":
      return Math.max(0, clock.remainingMs ?? 0);
    case "running": {
      if (!clock.deadline) return 0;
      return Math.max(0, new Date(clock.deadline).getTime() - now);
    }
    case "ended":
      return 0;
  }
}

export function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export type InterviewAction = "start" | "pause" | "resume" | "end";

const TRANSITIONS: Record<InterviewStatus, Partial<Record<InterviewAction, InterviewStatus>>> = {
  draft: { start: "running", end: "ended" },
  running: { pause: "paused", end: "ended" },
  paused: { resume: "running", end: "ended" },
  ended: {},
};

export function nextInterviewStatus(status: InterviewStatus, action: InterviewAction): InterviewStatus | null {
  return TRANSITIONS[status][action] ?? null;
}

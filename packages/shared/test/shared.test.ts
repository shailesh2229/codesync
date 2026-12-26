import { describe, expect, it } from "vitest";
import {
  buildPaths, can, canTransitionRun, colorFor, formatClock, languageFromName, limitOutput,
  nextInterviewStatus, remainingMs, validateFileName, wouldCreateCycle,
} from "../src/index.js";

describe("file names", () => {
  it("accepts ordinary names", () => {
    expect(validateFileName("main.js")).toBeNull();
    expect(validateFileName("README")).toBeNull();
  });
  it("rejects unsafe names", () => {
    expect(validateFileName("")).not.toBeNull();
    expect(validateFileName(" a.js")).not.toBeNull();
    expect(validateFileName("..")).not.toBeNull();
    expect(validateFileName("a/b.js")).not.toBeNull();
    expect(validateFileName("x".repeat(121))).not.toBeNull();
  });
  it("detects languages from extensions", () => {
    expect(languageFromName("a.ts")).toBe("typescript");
    expect(languageFromName("a.PY")).toBe("python");
    expect(languageFromName(".env")).toBe("plaintext");
  });
});

describe("tree", () => {
  const nodes = [
    { id: "src", parentId: null, name: "src", kind: "folder" as const },
    { id: "lib", parentId: "src", name: "lib", kind: "folder" as const },
    { id: "a", parentId: "lib", name: "a.js", kind: "file" as const },
  ];
  it("builds paths", () => {
    expect(buildPaths(nodes).get("a")).toBe("src/lib/a.js");
  });
  it("rejects cycles", () => {
    expect(wouldCreateCycle(nodes, "src", "lib")).toBe(true);
    expect(wouldCreateCycle(nodes, "src", "src")).toBe(true);
    expect(wouldCreateCycle(nodes, "lib", null)).toBe(false);
    expect(wouldCreateCycle(nodes, "a", "src")).toBe(false);
  });
});

describe("permissions", () => {
  it("follows the role matrix", () => {
    expect(can("owner", "members:manage")).toBe(true);
    expect(can("editor", "file:write")).toBe(true);
    expect(can("editor", "members:manage")).toBe(false);
    expect(can("viewer", "file:write")).toBe(false);
    expect(can("viewer", "file:read")).toBe(true);
    expect(can(null, "file:read")).toBe(false);
  });
});

describe("interview clock", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  it("computes remaining time per status", () => {
    expect(remainingMs({ status: "draft", durationMs: 60_000, deadline: null, remainingMs: null }, now)).toBe(60_000);
    expect(remainingMs({ status: "running", durationMs: 60_000, deadline: new Date(now + 30_000), remainingMs: null }, now)).toBe(30_000);
    expect(remainingMs({ status: "running", durationMs: 60_000, deadline: new Date(now - 5), remainingMs: null }, now)).toBe(0);
    expect(remainingMs({ status: "paused", durationMs: 60_000, deadline: null, remainingMs: 12_345 }, now)).toBe(12_345);
    expect(remainingMs({ status: "ended", durationMs: 60_000, deadline: null, remainingMs: 5 }, now)).toBe(0);
  });
  it("formats", () => {
    expect(formatClock(65_000)).toBe("01:05");
    expect(formatClock(3_600_000)).toBe("1:00:00");
    expect(formatClock(999)).toBe("00:01");
  });
  it("only allows valid transitions", () => {
    expect(nextInterviewStatus("draft", "start")).toBe("running");
    expect(nextInterviewStatus("running", "resume")).toBeNull();
    expect(nextInterviewStatus("paused", "resume")).toBe("running");
    expect(nextInterviewStatus("ended", "start")).toBeNull();
  });
});

describe("runs", () => {
  it("guards job state transitions", () => {
    expect(canTransitionRun("queued", "running")).toBe(true);
    expect(canTransitionRun("succeeded", "running")).toBe(false);
    expect(canTransitionRun("running", "timed_out")).toBe(true);
  });
  it("limits output", () => {
    expect(limitOutput("hi", 10)).toEqual({ text: "hi", truncated: false });
    const r = limitOutput("x".repeat(2000), 1024);
    expect(r.truncated).toBe(true);
    expect(r.text.startsWith("x".repeat(1024))).toBe(true);
  });
  it("assigns stable colors", () => {
    expect(colorFor("abc")).toBe(colorFor("abc"));
  });
});

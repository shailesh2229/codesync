import { api } from "./api";
import type { DemoScenario, User } from "./types";

export const DEMO_COPY: Record<DemoScenario, { title: string; role: string; summary: string; points: string[] }> = {
  collab: {
    title: "Collaborative coding",
    role: "You're the room owner",
    summary: "Edit a small JavaScript project while a scripted teammate types in the same file.",
    points: ["Live cursors and concurrent edits", "Run code and share the output", "Chat, versions and restore"],
  },
  interview: {
    title: "Technical interview",
    role: "You're the candidate",
    summary: "Solve Two Sum against a server-owned clock, with visible and hidden tests.",
    points: ["Timed problem from the question library", "Run tests (Ctrl/⌘ + Shift + Enter)", "AI help switched off"],
  },
  viewer: {
    title: "Explore as viewer",
    role: "You're a read-only viewer",
    summary: "Watch someone build a rate limiter live. You can follow along and chat, but not edit.",
    points: ["Read-only editor", "Watch code appear in real time", "Ask questions in chat"],
  },
};

/** Creates a temporary demo room (and a guest session if needed). */
export async function startDemo(scenario: DemoScenario) {
  return api<{ roomId: string; expiresAt: string; user: User }>("/demo/start", { method: "POST", body: { scenario } });
}

export async function resetDemo(roomId: string) {
  return api<{ roomId: string }>("/demo/reset", { method: "POST", body: { roomId } });
}

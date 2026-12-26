import type { Role } from "@codesync/shared";

export interface User {
  id: string;
  /** Null for guests (they have no real address). */
  email: string | null;
  displayName: string;
  isGuest: boolean;
  emailVerified: boolean;
  expiresAt: string | null;
}

export type DemoScenario = "collab" | "interview" | "viewer";

export interface RoomListItem {
  id: string;
  name: string;
  visibility: "public" | "private";
  role: Role;
  ownerName: string;
  memberCount: number;
  fileCount: number;
  lastOpenedAt: string;
  updatedAt: string;
  interview: string | null;
  demo: DemoScenario | null;
  expiresAt: string | null;
  people: { id: string; displayName: string; color: string }[];
}

export interface RoomDetail {
  room: {
    id: string; name: string; visibility: "public" | "private"; ownerId: string; ownerName: string; createdAt: string;
    demo: DemoScenario | null; expiresAt: string | null; recordPlayback: boolean;
  };
  role: Role;
  members: { userId: string; displayName: string; email?: string; role: Role; joinedAt: string; color: string }[];
  features: { ai: boolean; runner: boolean; runnerProvider: string; runnable?: string[] };
}

export interface VersionItem {
  id: string; label: string; kind: "named" | "pre-restore"; createdAt: string; creatorId: string; creatorName: string; generation: number; size: number; lines: number;
}

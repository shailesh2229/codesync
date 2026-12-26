import type { Role } from "./roles.ts";
import type { InterviewStatus } from "./interview.ts";
import type { RunStatus, TestResult } from "./runs.ts";

export const MAX_UPDATE_BYTES = 256 * 1024;

export interface MemberSummary { userId: string; displayName: string; role: Role; color: string }
export interface FileSummary { id: string; parentId: string | null; name: string; kind: "file" | "folder"; generation: number; updatedAt: string }

export interface RoomJoinAck { ok: true; role: Role; members: MemberSummary[]; online: string[]; files: FileSummary[] }
export interface ErrorAck { ok: false; error: string; code?: string }

export interface FileSyncRequest { roomId: string; fileId: string; generation: number; stateVector: Uint8Array }
export interface FileSyncAck { ok: true; generation: number; update: Uint8Array; stateVector: Uint8Array; readOnly: boolean }

export interface FileUpdatePayload { roomId: string; fileId: string; generation: number; changeId: string; update: Uint8Array }
export interface FileUpdateAck { ok: true; seq: number; duplicate?: boolean }

export interface RemoteFileUpdate { fileId: string; generation: number; update: Uint8Array; seq: number; authorId: string }

export interface PresenceState {
  userId: string;
  displayName: string;
  color: string;
  fileId: string | null;
  /** Yjs relative positions, base64 encoded. */
  anchor: string | null;
  head: string | null;
  typing?: boolean;
}

export interface ChatMessage { id: string; roomId: string; authorId: string; authorName: string; text: string; createdAt: string; clientId?: string }

export interface InterviewState {
  id: string;
  roomId: string;
  title: string;
  prompt: string;
  status: InterviewStatus;
  durationMs: number;
  deadline: string | null;
  remainingMs: number | null;
  serverNow: string;
  functionName: string;
  allowAi: boolean;
  allowRun: boolean;
  testCases: { id: string; name: string; input: string; expected: string; hidden?: boolean }[];
  difficulty: "easy" | "medium" | "hard" | null;
  questionId: string | null;
  language: "javascript" | "python";
  hostId: string;
}

export interface RunResult {
  id: string;
  roomId: string;
  fileId: string;
  fileName: string;
  revision: string;
  status: RunStatus;
  stdout: string;
  stderr: string;
  durationMs: number | null;
  tests: TestResult[] | null;
  requesterId: string;
  requesterName: string;
  createdAt: string;
  provider: string;
  language: string;
  /** True when the result came from the interviewer's browser or a server runner, not the requester's own. */
  verified: boolean;
  executedByName: string | null;
}

export interface CallSignal { roomId: string; to: string; from?: string; kind: "offer" | "answer" | "candidate" | "hangup" | "ring" | "decline"; data?: unknown }

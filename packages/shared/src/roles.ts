export const ROLES = ["owner", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export type Action =
  | "room:read"
  | "room:manage"
  | "members:manage"
  | "invite:create"
  | "file:write"
  | "file:read"
  | "chat:send"
  | "run:create"
  | "history:create"
  | "history:restore"
  | "interview:host";

const MATRIX: Record<Role, ReadonlySet<Action>> = {
  owner: new Set<Action>([
    "room:read", "room:manage", "members:manage", "invite:create", "file:write", "file:read",
    "chat:send", "run:create", "history:create", "history:restore", "interview:host",
  ]),
  editor: new Set<Action>(["room:read", "file:write", "file:read", "chat:send", "run:create", "history:create"]),
  viewer: new Set<Action>(["room:read", "file:read", "chat:send"]),
};

export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false;
  return MATRIX[role].has(action);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

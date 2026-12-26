export const MAX_FILE_NAME = 120;
export const MAX_FILE_DEPTH = 12;

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/;

/** Returns an error message, or null when the name is acceptable. */
export function validateFileName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Name cannot be empty";
  if (trimmed !== name) return "Name cannot start or end with spaces";
  if (name.length > MAX_FILE_NAME) return `Name must be ${MAX_FILE_NAME} characters or fewer`;
  if (name === "." || name === "..") return "Name cannot be . or ..";
  if (FORBIDDEN.test(name)) return "Name contains a character that is not allowed";
  return null;
}

export type LanguageId = "javascript" | "typescript" | "python" | "html" | "css" | "json" | "markdown" | "plaintext";

const EXT: Record<string, LanguageId> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
  ts: "typescript", tsx: "typescript", mts: "typescript",
  py: "python",
  html: "html", htm: "html",
  css: "css",
  json: "json",
  md: "markdown", markdown: "markdown",
};

export function languageFromName(name: string): LanguageId {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "plaintext";
  return EXT[name.slice(dot + 1).toLowerCase()] ?? "plaintext";
}

/** Languages the runner can execute. Highlighting alone does not imply execution support. */
export type RunnableLanguage = "javascript" | "python";
export const RUNNABLE_LANGUAGES: readonly RunnableLanguage[] = ["javascript", "python"];
export function runnableLanguage(name: string): RunnableLanguage | null {
  const lang = languageFromName(name);
  return (RUNNABLE_LANGUAGES as readonly string[]).includes(lang) ? (lang as RunnableLanguage) : null;
}
export function isRunnable(name: string): boolean {
  return runnableLanguage(name) !== null;
}

export interface TreeNode { id: string; parentId: string | null; name: string; kind: "file" | "folder" }

/** Builds "src/lib/a.js" style paths for every node. Unknown parents are treated as root. */
export function buildPaths<T extends TreeNode>(nodes: T[]): Map<string, string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<string, string>();
  const resolve = (n: T, guard = 0): string => {
    const cached = out.get(n.id);
    if (cached) return cached;
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const path = parent && guard < MAX_FILE_DEPTH * 4 ? `${resolve(parent, guard + 1)}/${n.name}` : n.name;
    out.set(n.id, path);
    return path;
  };
  nodes.forEach((n) => resolve(n));
  return out;
}

/** True when moving `nodeId` under `newParentId` would create a cycle. */
export function wouldCreateCycle(nodes: TreeNode[], nodeId: string, newParentId: string | null): boolean {
  if (newParentId === null) return false;
  if (newParentId === nodeId) return true;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let cursor: string | null = newParentId;
  let steps = 0;
  while (cursor && steps++ < 10_000) {
    if (cursor === nodeId) return true;
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return false;
}

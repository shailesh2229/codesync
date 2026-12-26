import { API_URL } from "./config";

const seen = new Set<string>();

/** Sends a browser error to the API (deduplicated, at most 10 per page load). Never throws. */
export function reportClientError(error: unknown, kind: "error" | "unhandledrejection" | "boundary" = "error") {
  if (process.env.NODE_ENV === "development") return;
  const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Unknown error");
  const key = `${kind}:${err.message}`;
  if (seen.has(key) || seen.size >= 10) return;
  seen.add(key);
  const body = JSON.stringify({
    message: err.message.slice(0, 500),
    stack: err.stack?.slice(0, 4000),
    url: location.origin + location.pathname,
    kind,
    release: process.env.NEXT_PUBLIC_RELEASE,
  });
  fetch(`${API_URL}/client-errors`, { method: "POST", body, headers: { "content-type": "application/json" }, credentials: "include", keepalive: true }).catch(() => {});
}

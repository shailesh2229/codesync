import { API_URL } from "./config";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: { fields?: Record<string, string>; [k: string]: unknown }) {
    super(message);
  }
  get fields(): Record<string, string> {
    return this.details?.fields ?? {};
  }
}

type Json = Record<string, unknown> | unknown[];

export async function api<T = unknown>(path: string, init: Omit<RequestInit, "body"> & { body?: Json } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the CodeSync server. Check your connection.", "network");
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const body = (data ?? {}) as { error?: string; code?: string; details?: ApiError["details"] };
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.code, body.details);
  }
  return data as T;
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const apiUrl = (path: string) => `${API_URL}${path}`;

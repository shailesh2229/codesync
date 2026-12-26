export const API_ORIGIN = process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://localhost:4100";
export const API_URL = `${API_ORIGIN}/api/v1`;

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  ...(process.env.NEXT_PUBLIC_TURN_URL
    ? [{ urls: process.env.NEXT_PUBLIC_TURN_URL, username: process.env.NEXT_PUBLIC_TURN_USERNAME, credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL }]
    : []),
];

/** Public links shown on the landing page; each is hidden when not configured. */
export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL ?? "";
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL ?? "";
export const WALKTHROUGH_URL = process.env.NEXT_PUBLIC_WALKTHROUGH_URL ?? "/walkthrough.webm";

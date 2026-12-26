import type { Db } from "../lib/db.js";
import { newToken } from "../lib/tokens.js";

const ADJ = ["Swift", "Quiet", "Bright", "Clever", "Brave", "Calm", "Lucky", "Sunny", "Bold", "Kind"];
const NOUN = ["Otter", "Falcon", "Panda", "Fox", "Koala", "Heron", "Lynx", "Owl", "Badger", "Orca"];

export function guestName() {
  const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
  return `${pick(ADJ)} ${pick(NOUN)}`;
}

/** Guests have an unroutable placeholder email; it is never shown or emailed. */
export async function createGuest(db: Db, displayName: string, ttlMs: number, opts: { bot?: boolean } = {}) {
  return db.user.create({
    data: {
      email: `${opts.bot ? "bot" : "guest"}-${newToken(9).toLowerCase()}@guest.codesync.invalid`,
      displayName,
      isGuest: true,
      isBot: Boolean(opts.bot),
      expiresAt: new Date(Date.now() + ttlMs),
    },
  });
}

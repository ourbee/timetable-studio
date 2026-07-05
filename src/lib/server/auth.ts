// Passphrase protection for a single-user, no-login app.
//
// How it works, in plain terms:
//  - The owner sets APP_PASSPHRASE as a server environment variable.
//  - To unlock, the browser POSTs the passphrase once to /api/auth.
//  - If it matches, the server sets an httpOnly cookie containing a hash
//    (not the passphrase itself). The browser cannot read this cookie from
//    JavaScript, and the hash is useless without the server recomputing it.
//  - Every write route calls isUnlocked() before saving anything.
// Changing APP_PASSPHRASE invalidates all existing unlock cookies.

import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";

export const UNLOCK_COOKIE = "tts_unlock";

export function passphraseSet(): boolean {
  return Boolean(process.env.APP_PASSPHRASE);
}

/** The value stored in the unlock cookie: a salted hash of the passphrase. */
export function unlockToken(): string | null {
  const p = process.env.APP_PASSPHRASE;
  if (!p) return null;
  return createHash("sha256").update(`timetable-studio:${p}`).digest("hex");
}

export function passphraseMatches(attempt: string): boolean {
  const p = process.env.APP_PASSPHRASE;
  if (!p) return false;
  const a = createHash("sha256").update(attempt).digest();
  const b = createHash("sha256").update(p).digest();
  return timingSafeEqual(a, b);
}

export function isUnlocked(request: NextRequest): boolean {
  const token = unlockToken();
  if (!token) return false;
  return request.cookies.get(UNLOCK_COOKIE)?.value === token;
}

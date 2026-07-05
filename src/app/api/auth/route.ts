// POST /api/auth   { passphrase } — unlock editing (sets httpOnly cookie)
// DELETE /api/auth               — lock again (clears the cookie)

import { NextResponse } from "next/server";
import {
  passphraseMatches,
  passphraseSet,
  unlockToken,
  UNLOCK_COOKIE,
} from "@/lib/server/auth";

export async function POST(request: Request) {
  if (!passphraseSet()) {
    return NextResponse.json(
      { ok: false, error: "No passphrase is configured on the server yet." },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const attempt = typeof body?.passphrase === "string" ? body.passphrase : "";

  if (!passphraseMatches(attempt)) {
    return NextResponse.json(
      { ok: false, error: "Wrong passphrase." },
      { status: 401 }
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(UNLOCK_COOKIE, unlockToken()!, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30, // stay unlocked for 30 days on this browser
    path: "/",
  });
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(UNLOCK_COOKIE);
  return response;
}

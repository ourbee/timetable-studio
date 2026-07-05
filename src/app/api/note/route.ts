// The Stage-1 proof that storage works end-to-end:
// GET /api/note        — anyone can read the test note
// PUT /api/note {text} — only an unlocked browser can save it

import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { isUnlocked } from "@/lib/server/auth";

const KEY = "test_note";

export async function GET() {
  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase is not configured yet." },
      { status: 503 }
    );
  }

  const { data, error } = await supabase
    .from("settings")
    .select("value, updated_at")
    .eq("key", KEY)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    text: data?.value?.text ?? "",
    updatedAt: data?.updated_at ?? null,
  });
}

export async function PUT(request: NextRequest) {
  if (!isUnlocked(request)) {
    return NextResponse.json(
      { ok: false, error: "Locked. Enter the passphrase to save changes." },
      { status: 401 }
    );
  }

  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "Supabase is not configured yet." },
      { status: 503 }
    );
  }

  const body = await request.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.slice(0, 2000) : "";

  const { error } = await supabase
    .from("settings")
    .upsert({ key: KEY, value: { text }, updated_at: new Date().toISOString() });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

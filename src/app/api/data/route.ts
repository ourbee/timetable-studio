// GET /api/data — everything at once (used for the JSON backup download).

import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { ALLOWED_KEYS } from "./keys";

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
    .select("key, value, updated_at")
    .in("key", [...ALLOWED_KEYS]);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const out: Record<string, unknown> = {};
  (data ?? []).forEach((row) => (out[row.key] = row.value));
  return NextResponse.json({
    ok: true,
    exportedAt: new Date().toISOString(),
    app: "timetable-studio",
    data: out,
  });
}

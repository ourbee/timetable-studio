// GET /api/data/<key>  — read one stored document (public)
// PUT /api/data/<key>  — save one document (requires the unlock cookie)
// Keys are whitelisted in ../keys.ts; anything else is rejected.

import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/server/supabase";
import { isUnlocked } from "@/lib/server/auth";
import { isAllowedKey } from "../keys";

type Ctx = { params: Promise<{ key: string }> };

export async function GET(_request: NextRequest, ctx: Ctx) {
  const { key } = await ctx.params;
  if (!isAllowedKey(key)) {
    return NextResponse.json({ ok: false, error: "Unknown data key." }, { status: 404 });
  }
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
    .eq("key", key)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    value: data?.value ?? null,
    updatedAt: data?.updated_at ?? null,
  });
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  const { key } = await ctx.params;
  if (!isAllowedKey(key)) {
    return NextResponse.json({ ok: false, error: "Unknown data key." }, { status: 404 });
  }
  if (!isUnlocked(request)) {
    return NextResponse.json(
      { ok: false, error: "Locked. Enter the passphrase on the Home page first." },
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

  const body = await request.json().catch(() => undefined);
  if (body === undefined || !("value" in body)) {
    return NextResponse.json(
      { ok: false, error: "Request must be JSON like { value: ... }." },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("settings")
    .upsert({ key, value: body.value, updated_at: new Date().toISOString() });

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

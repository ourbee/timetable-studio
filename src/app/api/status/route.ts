// GET /api/status — the health checklist shown on the home page.
// Reports what is configured and reachable, never any secret values.

import { NextRequest, NextResponse } from "next/server";
import { getSupabase, supabaseConfigured } from "@/lib/server/supabase";
import { isUnlocked, passphraseSet } from "@/lib/server/auth";

export async function GET(request: NextRequest) {
  let supabaseReachable = false;
  let schemaInstalled = false;

  const supabase = getSupabase();
  if (supabase) {
    const { error } = await supabase.from("settings").select("key").limit(1);
    if (!error) {
      supabaseReachable = true;
      schemaInstalled = true;
    } else if (error.code === "42P01") {
      // "relation does not exist" — connected fine, but schema.sql not run yet
      supabaseReachable = true;
    }
  }

  return NextResponse.json({
    supabaseConfigured: supabaseConfigured(),
    supabaseReachable,
    schemaInstalled,
    passphraseSet: passphraseSet(),
    unlocked: isUnlocked(request),
  });
}

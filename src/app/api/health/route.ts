import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { RECIPE_MODEL } from "@/lib/models";
import { createAnonClient } from "@/lib/supabase/anon";

const CHECK_TIMEOUT_MS = 10_000;

/** Compare hashes, so the time taken says nothing about the key */
function keyMatches(given: string, expected: string): boolean {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(given), hash(expected));
}

/** The database answers a signed-out request (this token matches nothing) */
async function checkSupabase(): Promise<void> {
  const { error } = await createAnonClient()
    .rpc("get_shared_recipe", { token_input: "health-check" })
    .abortSignal(AbortSignal.timeout(CHECK_TIMEOUT_MS));
  if (error) throw error;
}

/** The API key works and the import model still exists. Uses no tokens. */
async function checkAnthropic(): Promise<void> {
  await new Anthropic({ timeout: CHECK_TIMEOUT_MS, maxRetries: 0 }).models.retrieve(RECIPE_MODEL);
}

async function passes(name: string, check: () => Promise<void>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch (error) {
    console.error(`[health] ${name}`, error);
    return false;
  }
}

/** GET — for the daily check (docs/RUNBOOK.md). Outside the sign-in
 *  middleware, so it checks its own key. */
export async function GET(request: NextRequest) {
  const expected = process.env.HEALTH_CHECK_KEY;
  if (!expected) return NextResponse.json({ error: "Health check isn't set up" }, { status: 503 });
  if (!keyMatches(request.headers.get("x-health-key") ?? "", expected)) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const [supabase, anthropic] = await Promise.all([passes("supabase", checkSupabase), passes("anthropic", checkAnthropic)]);
  const ok = supabase && anthropic;
  return NextResponse.json({ ok, supabase, anthropic }, { status: ok ? 200 : 503 });
}

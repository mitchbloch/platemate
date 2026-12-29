import { NextResponse } from "next/server";
import { NotAllowedError } from "@/lib/household";

/** Turn a household failure into something the person can act on. Anything
 *  unexpected is a 500, with the detail only in the logs. */
export function householdErrorResponse(error: unknown, label: string, fallback: string): NextResponse {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };

  // 42501: insufficient_privilege. regenerate_invite_code raises a plain
  // exception, so match its message.
  if (error instanceof NotAllowedError || code === "42501" || message?.includes("Only household admins")) {
    return NextResponse.json({ error: "Only household admins can do that" }, { status: 403 });
  }
  // From the keep_household_admin trigger (migration 022)
  if (code === "23514" && message?.includes("at least one admin")) {
    return NextResponse.json({ error: "A household needs at least one admin" }, { status: 409 });
  }
  // no_data_found, from remove_household_member
  if (code === "P0002") {
    return NextResponse.json({ error: "That person isn't in this household anymore" }, { status: 404 });
  }
  console.error(`[${label}]`, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

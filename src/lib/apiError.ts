import { NextResponse } from "next/server";

/** The answer for an unexpected error: `message` for the user, the cause in
 *  the log only, since database errors describe our tables. */
export function apiError(error: unknown, message: string): NextResponse {
  console.error(`[api] ${message}`, error);
  return NextResponse.json({ error: message }, { status: 500 });
}

import { NextResponse } from "next/server";
import { authFailureOf } from "./supabase/authFailure";

/** The answer when the account is the problem: signed out, or not in a
 *  household. Null for any other error. */
export function authErrorResponse(error: unknown): NextResponse | null {
  switch (authFailureOf(error)) {
    case "signed_out":
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    case "no_household":
      return NextResponse.json({ error: "Set up your household first", reason: "no_household" }, { status: 409 });
    case null:
      return null;
  }
}

/** The answer for an unexpected error: `message` for the user, the cause in
 *  the log only, since database errors describe our tables. */
export function apiError(error: unknown, message: string): NextResponse {
  const authError = authErrorResponse(error);
  if (authError) return authError;
  console.error(`[api] ${message}`, error);
  return NextResponse.json({ error: message }, { status: 500 });
}

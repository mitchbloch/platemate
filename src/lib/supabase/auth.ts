import { cache } from "react";
import { createClient } from "./server";
import { redirect } from "next/navigation";
import { withAuthFailure, type AuthFailure } from "./authFailure";

// Memoized per request with React cache(): a page render used to call
// getActiveHouseholdId() once per DAL call (4–5× on /plan). cache() does
// nothing in API routes, so there each call still reads the profile.

/** The signed-in person's id, or null. Checks the session against the
 *  project's public signing key, without a call to the auth server. A session
 *  ended on another device lasts until its token expires (an hour at most),
 *  as it does in the middleware and in the database. */
export const getUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  return error ? null : (data?.claims.sub ?? null);
});

/** The whole user (email, name), fresh from the auth server. Use it for
 *  those, and before changing who belongs to a household. */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  return user;
});

/** Redirects a page; `apiError` turns it into a status in an API route. */
function leaveFor(path: string, failure: AuthFailure): never {
  try {
    redirect(path);
  } catch (error) {
    throw withAuthFailure(error, failure);
  }
}

/** Get the active household ID for the current user. Throws if not found. */
export const getActiveHouseholdId = cache(async (): Promise<string> => {
  const [supabase, userId] = await Promise.all([createClient(), getUserId()]);
  if (!userId) leaveFor("/login", "signed_out");

  const { data: profile, error: profileError } = await supabase
    .from("user_profiles")
    .select("active_household_id")
    .eq("id", userId)
    .maybeSingle();

  // A failed lookup says nothing about the household
  if (profileError) throw profileError;
  if (!profile?.active_household_id) {
    leaveFor("/signup?step=household", "no_household");
  }

  return profile.active_household_id as string;
});

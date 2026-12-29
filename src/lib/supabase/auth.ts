import { cache } from "react";
import { createClient } from "./server";
import { redirect } from "next/navigation";
import { withAuthFailure, type AuthFailure } from "./authFailure";

// Both helpers are memoized per request with React cache(): a page render
// used to call getActiveHouseholdId() once per DAL call (4–5× on /plan),
// each hitting the auth server and the profile table again.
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
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    leaveFor("/login", "signed_out");
  }

  const { data: profile, error: profileError } = await supabase
    .from("user_profiles")
    .select("active_household_id")
    .eq("id", user.id)
    .maybeSingle();

  // A failed lookup says nothing about the household
  if (profileError) throw profileError;
  if (!profile?.active_household_id) {
    leaveFor("/signup?step=household", "no_household");
  }

  return profile.active_household_id as string;
});

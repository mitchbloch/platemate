/** Why a request can't be answered for this account. */
export type AuthFailure = "signed_out" | "no_household";

/** Marks an error, so that API routes can answer with a status where a page
 *  follows the error's redirect. */
export function withAuthFailure(error: unknown, failure: AuthFailure): unknown {
  return Object.assign(error as object, { authFailure: failure });
}

export function authFailureOf(error: unknown): AuthFailure | null {
  return (error as { authFailure?: AuthFailure } | null)?.authFailure ?? null;
}

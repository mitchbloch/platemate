import { createClient } from "./supabase/server";

/** What a paid Claude call is for. Matches the kinds in migration 020. */
export type AiQuotaKind = "import" | "generate";

const USER_LIMIT_MESSAGES: Record<AiQuotaKind, string> = {
  import: "You've reached today's import limit — try again tomorrow",
  generate: "You've reached today's limit for recipe generation — try again tomorrow",
};
const GLOBAL_LIMIT_MESSAGE = "Platemate has reached its limit for today — try again tomorrow";

/** Count one Claude call against the daily limits. Call this before the
 *  request to Claude, so failed and abandoned calls count too.
 *
 *  Returns null when the call may go ahead, otherwise the message to show.
 *  Throws when the limit can't be checked: no check, no paid call. The limits
 *  themselves live in the database function (migration 020). */
export async function consumeAiQuota(kind: AiQuotaKind): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("consume_ai_quota", { p_kind: kind });

  if (!error && data === "ok") return null;
  if (!error && data === "user_limit") return USER_LIMIT_MESSAGES[kind];
  if (!error && data === "global_limit") {
    // Nobody can import or generate until this clears, so leave a trace
    console.error("[ai-quota] daily limit for all users reached");
    return GLOBAL_LIMIT_MESSAGE;
  }
  // The import form shows this message; the database's own goes to the logs
  throw new Error("Couldn't check your daily limit — try again in a minute", {
    cause: error ?? new Error(`Unexpected consume_ai_quota result: ${JSON.stringify(data)}`),
  });
}

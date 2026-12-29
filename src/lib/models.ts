// Every Claude model id the app uses. Anthropic retires old ids and calls to
// them then fail with a 404 (that broke every import in June 2026), so keep them
// here only: `models.test.ts` fails if one is written anywhere else.

/** Recipe import and recipe generation. */
export const RECIPE_MODEL = "claude-sonnet-5-5";

/** One-off data backfills in `scripts/`. */
export const BACKFILL_MODEL = "claude-haiku-5-5";

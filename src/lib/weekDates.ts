/**
 * Week arithmetic on YYYY-MM-DD strings. Client-safe, and independent of the
 * device's clock and timezone. "This week" comes from the server
 * (mealPlans.getWeekStart) and is passed down.
 */

/** What the API answers when a week parameter isn't one. */
export const WEEK_START_ERROR = "Week must be a Sunday (YYYY-MM-DD)";

/** A real calendar date that is a Sunday. */
export function isWeekStart(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 0;
}

export function shiftWeek(weekStart: string, weeks: number): string {
  const date = new Date(`${weekStart}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return date.toISOString().slice(0, 10);
}

/** "Mar 23" */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Week of Mar 23" */
export function formatWeekLabel(weekStart: string): string {
  return `Week of ${formatDay(weekStart)}`;
}

/** A week inside a sentence: "this week", "next week", "the week of Mar 23" */
export function nameWeek(weekStart: string, currentWeek: string): string {
  if (weekStart === currentWeek) return "this week";
  if (weekStart === shiftWeek(currentWeek, 1)) return "next week";
  return `the week of ${formatDay(weekStart)}`;
}

// ── The week picked by hand ──

const PICKED_WEEK_COOKIE = "platemate-week";
const PICKED_WEEK_MAX_AGE_S = 12 * 60 * 60;

/** Remember a week the user chose, so Plan and Grocery both open on it. */
export function rememberWeek(weekStart: string) {
  document.cookie = `${PICKED_WEEK_COOKIE}=${weekStart}; path=/; max-age=${PICKED_WEEK_MAX_AGE_S}; samesite=lax`;
}

export function readPickedWeek(cookies: { get(name: string): { value: string } | undefined }): string | null {
  const value = cookies.get(PICKED_WEEK_COOKIE)?.value;
  return isWeekStart(value) ? value : null;
}

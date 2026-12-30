import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { shiftWeek } from "./weekDates";

/** Batch-insert cooked recipes. Skips any already logged for the same recipe+date. Returns count logged. */
export async function logCookedRecipes(
  entries: Array<{ recipeId: string; cookedAt: string }>,
): Promise<number> {
  if (entries.length === 0) return 0;

  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();

  // Check for existing entries to avoid duplicates
  const { data: existing } = await supabase
    .from("recipe_history")
    .select("recipe_id, cooked_at")
    .eq("household_id", householdId)
    .in("recipe_id", entries.map((e) => e.recipeId))
    .in("cooked_at", [...new Set(entries.map((e) => e.cookedAt))]);

  const existingSet = new Set(
    (existing ?? []).map((r) => `${r.recipe_id}:${r.cooked_at}`),
  );

  const newEntries = entries.filter(
    (e) => !existingSet.has(`${e.recipeId}:${e.cookedAt}`),
  );

  if (newEntries.length === 0) return 0;

  const { error } = await supabase.from("recipe_history").insert(
    newEntries.map((e) => ({
      household_id: householdId,
      recipe_id: e.recipeId,
      cooked_at: e.cookedAt,
    })),
  );

  if (error) throw error;
  return newEntries.length;
}

/** Get the most recent cooked_at date for each recipe. Returns recipeId → ISO date map. */
export async function getLastCookedDates(): Promise<Record<string, string>> {
  const supabase = await createClient();
  // Scope by active household — RLS alone returns rows from every household
  // the user belongs to.
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipe_history")
    .select("recipe_id, cooked_at")
    .eq("household_id", householdId)
    .order("cooked_at", { ascending: false });

  if (error) throw error;

  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    // First occurrence per recipe_id is the most recent (ordered desc)
    if (!map[row.recipe_id]) {
      map[row.recipe_id] = row.cooked_at;
    }
  }
  return map;
}

/** The recipes cooked on any day of the week that starts on `weekStart`. */
export async function getRecipesCookedInWeek(weekStart: string): Promise<string[]> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipe_history")
    .select("recipe_id")
    .eq("household_id", householdId)
    .gte("cooked_at", weekStart)
    .lt("cooked_at", shiftWeek(weekStart, 1));

  if (error) throw error;
  return [...new Set((data ?? []).map((row) => row.recipe_id as string))];
}

/** Whether this household cooked a recipe today, and the last date before. */
export async function getCookedDates(recipeId: string, today: string): Promise<{ today: boolean; last: string | null }> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipe_history")
    .select("cooked_at")
    .eq("household_id", householdId)
    .eq("recipe_id", recipeId)
    .lte("cooked_at", today)
    .order("cooked_at", { ascending: false });

  if (error) throw error;
  const dates = (data ?? []).map((row) => row.cooked_at as string);
  return { today: dates[0] === today, last: dates.find((date) => date !== today) ?? null };
}

/** Take back that a recipe was cooked on a date. */
export async function removeCooked(recipeId: string, cookedAt: string): Promise<void> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { error } = await supabase
    .from("recipe_history")
    .delete()
    .eq("household_id", householdId)
    .eq("recipe_id", recipeId)
    .eq("cooked_at", cookedAt);

  if (error) throw error;
}

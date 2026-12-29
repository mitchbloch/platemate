import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { RECIPE_SUMMARY_COLUMNS, recipeIdInActiveHousehold, rowToRecipe, rowToRecipeSummary } from "./recipes";
import type { MealPlan, MealPlanRecipe, Recipe, RecipeSummary, MealType } from "./types";

// ── Row Converters ──

function rowToMealPlan(row: Record<string, unknown>): MealPlan {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    weekStart: row.week_start as string,
    notes: row.notes as string | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function rowToMealPlanRecipe(row: Record<string, unknown>): MealPlanRecipe {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    mealPlanId: row.meal_plan_id as string,
    recipeId: row.recipe_id as string,
    dayOfWeek: row.day_of_week as number,
    mealType: row.meal_type as MealType,
    servingsOverride: row.servings_override as number | null,
  };
}

// ── Helpers ──

/** The timezone weeks roll over in. Server code runs in UTC on Vercel, so
 *  using the ambient timezone would advance the week at 8pm Eastern. */
const APP_TIME_ZONE = "America/New_York";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Returns the Sunday of the given date's week as an ISO date string (YYYY-MM-DD) */
export function getWeekStart(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;

  const dayIndex = WEEKDAYS.indexOf(get("weekday"));
  // Subtract in UTC so DST transitions can't shift the calendar date
  const utcMidnight = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")));
  const sunday = new Date(utcMidnight - dayIndex * 86_400_000);
  return sunday.toISOString().slice(0, 10);
}

// ── Meal Plan CRUD ──

export async function getMealPlanByWeek(weekStart: string): Promise<MealPlan | null> {
  const supabase = await createClient();
  // Scope by active household — RLS alone returns rows from every household
  // the user belongs to, which breaks for multi-household members.
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("meal_plans")
    .select("*")
    .eq("household_id", householdId)
    .eq("week_start", weekStart)
    .maybeSingle();

  if (error || !data) return null;
  return rowToMealPlan(data);
}

export async function createMealPlan(weekStart: string, notes?: string): Promise<string> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("meal_plans")
    .insert({ week_start: weekStart, notes: notes ?? null, household_id: householdId })
    .select("id")
    .single();

  if (error) {
    // Unique violation: another household member created this week's plan
    // concurrently — use theirs.
    if ((error as { code?: string }).code === "23505") {
      const existing = await getMealPlanByWeek(weekStart);
      if (existing) return existing.id;
    }
    throw error;
  }
  return data.id;
}

/** A week's plan and its recipes. Null plan and no meals if there is no plan. */
async function loadWeek<R>(weekStart: string, recipeColumns: string, toRecipe: (row: Record<string, unknown>) => R) {
  const plan = await getMealPlanByWeek(weekStart);
  if (!plan) return { plan: null, meals: [] };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meal_plan_recipes")
    .select(`*, recipe:recipes(${recipeColumns})`)
    .eq("meal_plan_id", plan.id);

  if (error) throw error;

  const meals = ((data ?? []) as unknown as Record<string, unknown>[]).flatMap((row) => {
    const recipeRow = row.recipe as Record<string, unknown> | null;
    // Null when the recipe belongs to a household this person isn't in
    return recipeRow ? [{ ...rowToMealPlanRecipe(row), recipe: toRecipe(recipeRow) }] : [];
  });

  return { plan, meals };
}

type Week<R> = Promise<{ plan: MealPlan | null; meals: Array<MealPlanRecipe & { recipe: R }> }>;

/** A week with everything in its recipes, for building the grocery list. */
export async function getMealPlanWithRecipes(weekStart: string): Week<Recipe> {
  return loadWeek(weekStart, "*", rowToRecipe);
}

/** A week as Plan and Home show it. */
export async function getMealPlanWithSummaries(weekStart: string): Week<RecipeSummary> {
  return loadWeek(weekStart, RECIPE_SUMMARY_COLUMNS, rowToRecipeSummary);
}

/** Get just the recipe IDs in a plan (lightweight check for completion detection) */
export async function getMealPlanRecipeIds(mealPlanId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meal_plan_recipes")
    .select("recipe_id")
    .eq("meal_plan_id", mealPlanId);

  if (error) throw error;
  return (data ?? []).map((row) => row.recipe_id);
}

/** Returns the planned meal, or null when the recipe isn't one of the active
 *  household's. Planning a recipe twice returns the meal already there. */
export async function addRecipeToMealPlan(
  mealPlanId: string,
  recipeId: string,
  mealType: MealType,
): Promise<MealPlanRecipe | null> {
  if (!(await recipeIdInActiveHousehold(recipeId))) return null;
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("meal_plan_recipes")
    .insert({
      household_id: householdId,
      meal_plan_id: mealPlanId,
      recipe_id: recipeId,
      day_of_week: 0, // unassigned — Phase 3 uses unordered sets
      meal_type: mealType,
    })
    .select()
    .single();

  if (!error) return rowToMealPlanRecipe(data);
  // Unique violation: a double tap, or the other phone just added it
  if (error.code !== "23505") throw error;
  const existing = await supabase
    .from("meal_plan_recipes")
    .select()
    .eq("meal_plan_id", mealPlanId)
    .eq("recipe_id", recipeId)
    .single();
  if (existing.error) throw existing.error;
  return rowToMealPlanRecipe(existing.data);
}

/** Plan a meal for a number of servings; null goes back to the recipe's own.
 *  Returns the recipe it is for, or null when the meal is no longer planned. */
export async function setPlannedServings(
  mealPlanId: string,
  mealPlanRecipeId: string,
  servings: number | null,
): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meal_plan_recipes")
    .update({ servings_override: servings })
    .eq("id", mealPlanRecipeId)
    .eq("meal_plan_id", mealPlanId)
    .select("recipe_id")
    .maybeSingle();

  if (error) throw error;
  return data?.recipe_id ?? null;
}

export async function removeRecipeFromMealPlan(mealPlanRecipeId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("meal_plan_recipes")
    .delete()
    .eq("id", mealPlanRecipeId);

  if (error) throw error;
}

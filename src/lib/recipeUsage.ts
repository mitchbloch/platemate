import { createClient } from "./supabase/server";
import { getWeekStart } from "./mealPlans";
import type { RecipeUsage } from "./deleteWarning";

export async function getRecipeUsage(recipeId: string): Promise<RecipeUsage> {
  const supabase = await createClient();
  const [planned, history, ratings, shares] = await Promise.all([
    supabase.from("meal_plan_recipes").select("id, meal_plans!inner(week_start)").eq("recipe_id", recipeId),
    supabase.from("recipe_history").select("id").eq("recipe_id", recipeId).limit(1),
    supabase.from("recipe_ratings").select("recipe_id").eq("recipe_id", recipeId).limit(1),
    supabase.from("recipe_shares").select("id").eq("recipe_id", recipeId).is("revoked_at", null).limit(1),
  ]);
  for (const { error } of [planned, history, ratings, shares]) if (error) throw error;

  const currentWeek = getWeekStart();
  // One plan per meal, though the generated types can't tell
  const weeks = (planned.data ?? []).map((m) => (m.meal_plans as unknown as { week_start: string }).week_start);
  return {
    thisWeek: weeks.includes(currentWeek),
    laterWeeks: weeks.filter((week) => week > currentWeek).length,
    pastWeeks: weeks.filter((week) => week < currentWeek).length,
    cooked: (history.data ?? []).length > 0,
    rated: (ratings.data ?? []).length > 0,
    shared: (shares.data ?? []).length > 0,
  };
}

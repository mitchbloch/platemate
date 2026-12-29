import { getDisplayNames } from "./household";
import { createClient } from "./supabase/server";
import { getActiveHouseholdId, getUserId } from "./supabase/auth";
import { averageRatings, type RatingAverages, type RecipeRatings } from "./ratings";

/** Household average for every rated recipe. */
export async function getRatingAverages(): Promise<RatingAverages> {
  const supabase = await createClient();
  // Scope by active household — RLS alone returns rows from every household
  // the user belongs to.
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipe_ratings")
    .select("recipe_id, rating")
    .eq("household_id", householdId);

  if (error) throw error;
  return averageRatings((data ?? []).map((r) => ({ recipeId: r.recipe_id, rating: r.rating })));
}

export async function getRecipeRatings(recipeId: string): Promise<RecipeRatings> {
  const [supabase, userId] = await Promise.all([createClient(), requireUserId()]);
  const { data, error } = await supabase
    .from("recipe_ratings")
    .select("user_id, rating")
    .eq("recipe_id", recipeId)
    .order("created_at");
  if (error) throw error;

  const rows = data ?? [];
  const others = rows.filter((r) => r.user_id !== userId);
  const names = await getDisplayNames(others.map((r) => r.user_id));

  return {
    mine: rows.find((r) => r.user_id === userId)?.rating ?? null,
    others: others.map((r) => ({ userId: r.user_id, name: names.get(r.user_id) ?? "Partner", rating: r.rating })),
  };
}

/** Set the signed-in person's rating. */
export async function setMyRating(recipe: { id: string; householdId: string }, rating: number): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), requireUserId()]);
  const { error } = await supabase
    .from("recipe_ratings")
    .upsert(
      { recipe_id: recipe.id, user_id: userId, household_id: recipe.householdId, rating },
      { onConflict: "recipe_id,user_id" },
    );
  if (error) throw error;
}

export async function clearMyRating(recipeId: string): Promise<void> {
  const [supabase, userId] = await Promise.all([createClient(), requireUserId()]);
  const { error } = await supabase
    .from("recipe_ratings")
    .delete()
    .eq("recipe_id", recipeId)
    .eq("user_id", userId);
  if (error) throw error;
}

async function requireUserId(): Promise<string> {
  const userId = await getUserId();
  if (!userId) throw new Error("Not authenticated");
  return userId;
}

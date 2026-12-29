import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { withNutrientFlags } from "./nutritionChecks";
import type { Recipe, ParsedRecipe, SavedRecipeRef } from "./types";

/** Convert Supabase row (snake_case) to Recipe (camelCase) */
export function rowToRecipe(row: Record<string, unknown>): Recipe {
  const nutrition = {
    ingredients: row.ingredients as Recipe["ingredients"],
    nutrition: row.nutrition as Recipe["nutrition"],
    nutritionStale: (row.nutrition_stale as boolean) ?? false,
  };
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    title: row.title as string,
    sourceUrl: row.source_url as string | null,
    sourceName: row.source_name as string | null,
    description: row.description as string | null,
    cuisine: row.cuisine as Recipe["cuisine"],
    mealType: row.meal_type as Recipe["mealType"],
    difficulty: row.difficulty as Recipe["difficulty"],
    servings: row.servings as number,
    totalTimeMinutes: row.total_time_minutes as number | null,
    ...nutrition,
    instructions: row.instructions as string[],
    dietaryFlags: withNutrientFlags((row.dietary_flags as Recipe["dietaryFlags"]) ?? [], nutrition),
    tags: row.tags as string[],
    imageUrl: row.image_url as string | null,
    isSlowCooker: row.is_slow_cooker as boolean,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

/** What can be saved beyond what an import or a draft contains */
type SavedFields = { sourceUrl?: string | null; nutritionStale?: boolean };

/** Convert Recipe/ParsedRecipe (camelCase) to Supabase row (snake_case) */
function recipeToRow(recipe: ParsedRecipe & SavedFields) {
  return {
    title: recipe.title,
    source_url: recipe.sourceUrl ?? null,
    source_name: recipe.sourceName,
    description: recipe.description,
    cuisine: recipe.cuisine,
    meal_type: recipe.mealType,
    difficulty: recipe.difficulty,
    servings: recipe.servings,
    total_time_minutes: recipe.totalTimeMinutes,
    ingredients: recipe.ingredients,
    instructions: recipe.instructions,
    nutrition: recipe.nutrition,
    nutrition_stale: recipe.nutritionStale === true,
    dietary_flags: recipe.dietaryFlags,
    tags: recipe.tags,
    image_url: recipe.imageUrl,
    is_slow_cooker: recipe.isSlowCooker,
  };
}

export async function listRecipes(): Promise<Recipe[]> {
  const supabase = await createClient();
  // Scope by active household — RLS alone returns rows from every household
  // the user belongs to.
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipes")
    .select("*")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(rowToRecipe);
}

/** The active household's recipes, with just what the duplicate check needs. */
export async function listRecipeSources(): Promise<(SavedRecipeRef & { sourceUrl: string | null })[]> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipes")
    .select("id, title, source_name, source_url")
    .eq("household_id", householdId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.id, title: r.title, sourceName: r.source_name, sourceUrl: r.source_url }));
}

export async function getRecipe(id: string): Promise<Recipe | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("recipes")
    .select("*")
    .eq("id", id)
    .single();

  if (error) return null;
  return rowToRecipe(data);
}

/** Whether the active household already has this exact recipe row. RLS
 *  alone answers "any household I belong to", which is the wrong question
 *  when deciding whether a shared recipe needs copying. */
export async function recipeIdInActiveHousehold(id: string): Promise<string | null> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipes")
    .select("id")
    .eq("id", id)
    .eq("household_id", householdId)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

export async function createRecipe(
  recipe: ParsedRecipe & SavedFields,
): Promise<string> {
  const supabase = await createClient();
  const householdId = await getActiveHouseholdId();
  const { data, error } = await supabase
    .from("recipes")
    .insert({ ...recipeToRow(recipe), household_id: householdId })
    .select("id")
    .single();

  if (error) throw error;
  return data.id;
}

export async function updateRecipe(
  id: string,
  updates: Partial<ParsedRecipe & SavedFields>,
): Promise<void> {
  const supabase = await createClient();

  const row: Record<string, unknown> = {};
  if (updates.title !== undefined) row.title = updates.title;
  if (updates.sourceUrl !== undefined) row.source_url = updates.sourceUrl;
  if (updates.sourceName !== undefined) row.source_name = updates.sourceName;
  if (updates.description !== undefined) row.description = updates.description;
  if (updates.cuisine !== undefined) row.cuisine = updates.cuisine;
  if (updates.mealType !== undefined) row.meal_type = updates.mealType;
  if (updates.difficulty !== undefined) row.difficulty = updates.difficulty;
  if (updates.servings !== undefined) row.servings = updates.servings;
  if (updates.totalTimeMinutes !== undefined) row.total_time_minutes = updates.totalTimeMinutes;
  if (updates.ingredients !== undefined) row.ingredients = updates.ingredients;
  if (updates.instructions !== undefined) row.instructions = updates.instructions;
  if (updates.nutrition !== undefined) row.nutrition = updates.nutrition;
  if (updates.nutritionStale !== undefined) row.nutrition_stale = updates.nutritionStale;
  if (updates.dietaryFlags !== undefined) row.dietary_flags = updates.dietaryFlags;
  if (updates.tags !== undefined) row.tags = updates.tags;
  if (updates.imageUrl !== undefined) row.image_url = updates.imageUrl;
  if (updates.isSlowCooker !== undefined) row.is_slow_cooker = updates.isSlowCooker;

  const { error } = await supabase
    .from("recipes")
    .update(row)
    .eq("id", id);

  if (error) throw error;
}

export async function deleteRecipe(id: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("recipes").delete().eq("id", id);
  if (error) throw error;
}

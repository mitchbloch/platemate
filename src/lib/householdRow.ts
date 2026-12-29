import type { GroceryCategory, Household, MealSchedule, NutritionPriority } from "./types";

/** Convert Supabase row to Household. On its own so the browser can use it
 *  too: household.ts is server-only. */
export function rowToHousehold(row: Record<string, unknown>): Household {
  return {
    id: row.id as string,
    name: row.name as string,
    inviteCode: row.invite_code as string,
    inviteCodeExpiresAt: row.invite_code_expires_at as string | null,
    groceryStores: row.grocery_stores as string[],
    defaultStore: row.default_store as string,
    mealSchedule: row.meal_schedule as MealSchedule,
    defaultServings: row.default_servings as number,
    householdSize: row.household_size as number,
    dietaryPreferences: row.dietary_preferences as string[],
    groceryCategories: row.grocery_categories as GroceryCategory[],
    nutritionPriorities: row.nutrition_priorities as NutritionPriority[],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

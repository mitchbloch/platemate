import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { getDefaultWeek } from "./defaultWeek";
import { getListPlan } from "./groceryList";
import { isBuilt, isListOutdated } from "./listPlan";
import { getMealPlanWithSummaries } from "./mealPlans";
import { MEAL_TYPES } from "./recipeValidation";
import { shiftWeek } from "./weekDates";
import type { MealPlanRecipe, RecipeSummary } from "./types";

export interface HomeData {
  hasRecipes: boolean;
  weekStart: string;
  /** The week Plan and Grocery open on by themselves. */
  defaultWeek: string;
  meals: (MealPlanRecipe & { recipe: RecipeSummary })[];
  shopping: {
    checked: number;
    total: number;
    /** The week's shop is done. */
    completed: boolean;
    /** Whether the list has what the planned meals need. */
    list: "missing" | "outdated" | "current";
  };
  /** How many meals are planned for next week. */
  nextWeekMeals: number;
}

/** What Home shows. Only reads: it doesn't create the week's grocery list. */
export async function getHome(): Promise<HomeData> {
  const { weekStart: defaultWeek, currentWeek } = await getDefaultWeek();
  const [supabase, householdId] = await Promise.all([createClient(), getActiveHouseholdId()]);
  const [recipes, { meals }, listPlan, nextWeek, items] = await Promise.all([
    supabase.from("recipes").select("id").eq("household_id", householdId).limit(1),
    getMealPlanWithSummaries(currentWeek),
    getListPlan(currentWeek),
    getListPlan(shiftWeek(currentWeek, 1)),
    supabase
      .from("grocery_list_items")
      .select("checked, grocery_lists!inner(week_start)")
      .eq("household_id", householdId)
      .eq("grocery_lists.week_start", currentWeek)
      .eq("dismissed", false),
  ]);
  if (recipes.error) throw recipes.error;
  if (items.error) throw items.error;

  const { builtFrom, planned, completed } = listPlan;
  const missing = Object.keys(planned).length > 0 && !isBuilt(builtFrom);
  return {
    hasRecipes: recipes.data.length > 0,
    weekStart: currentWeek,
    defaultWeek,
    meals: meals.sort((a, b) => MEAL_TYPES.indexOf(a.mealType) - MEAL_TYPES.indexOf(b.mealType)),
    shopping: {
      checked: items.data.filter((i) => i.checked).length,
      total: items.data.length,
      completed,
      list: missing ? "missing" : isListOutdated(builtFrom, planned) ? "outdated" : "current",
    },
    nextWeekMeals: Object.keys(nextWeek.planned).length,
  };
}

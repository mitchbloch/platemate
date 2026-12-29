import { cookies } from "next/headers";
import { createClient } from "./supabase/server";
import { getActiveHouseholdId } from "./supabase/auth";
import { getWeekStart } from "./mealPlans";
import { readPickedWeek, shiftWeek } from "./weekDates";

/** Which week Plan and Grocery open on. */
export function chooseWeek({ currentWeek, pickedWeek, currentCompleted, nextHasMeals }: {
  currentWeek: string;
  /** Chosen by hand on this device in the last 12 hours. */
  pickedWeek: string | null;
  currentCompleted: boolean;
  nextHasMeals: boolean;
}): string {
  if (pickedWeek) return pickedWeek;
  return currentCompleted || nextHasMeals ? shiftWeek(currentWeek, 1) : currentWeek;
}

export async function getDefaultWeek(): Promise<{ weekStart: string; currentWeek: string }> {
  const currentWeek = getWeekStart();
  const pickedWeek = readPickedWeek(await cookies());
  if (pickedWeek) return { weekStart: pickedWeek, currentWeek };

  const [supabase, householdId] = await Promise.all([createClient(), getActiveHouseholdId()]);
  const [completed, planned] = await Promise.all([
    supabase
      .from("grocery_lists")
      .select("id")
      .eq("household_id", householdId)
      .eq("week_start", currentWeek)
      .eq("status", "completed")
      .limit(1),
    supabase
      .from("meal_plan_recipes")
      .select("id, meal_plans!inner(week_start)")
      .eq("household_id", householdId)
      .eq("meal_plans.week_start", shiftWeek(currentWeek, 1))
      .limit(1),
  ]);
  // If a lookup fails its rule doesn't apply; the page still opens
  const weekStart = chooseWeek({
    currentWeek,
    pickedWeek,
    currentCompleted: (completed.data ?? []).length > 0,
    nextHasMeals: (planned.data ?? []).length > 0,
  });
  return { weekStart, currentWeek };
}

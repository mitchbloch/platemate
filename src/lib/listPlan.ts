// Whether a grocery list still matches the week's plan. Client-safe.
import type { MealPlanRecipe, PlanSnapshot } from "./types";

export interface ListPlan {
  /** What the week's list was last built from; null if it never was. */
  builtFrom: PlanSnapshot | null;
  /** What is planned now. */
  planned: PlanSnapshot;
  /** The week's shop is done, so its list is left alone. */
  completed: boolean;
}

export function planSnapshot(meals: Pick<MealPlanRecipe, "recipeId" | "servingsOverride">[]): PlanSnapshot {
  return Object.fromEntries(meals.map((m) => [m.recipeId, m.servingsOverride ?? null]));
}

/** False for a list that has only staples and items people added. */
export function isBuilt(builtFrom: PlanSnapshot | null): builtFrom is PlanSnapshot {
  return builtFrom !== null && Object.keys(builtFrom).length > 0;
}

/** Whether the plan has other recipes or servings than the list was built from. */
export function isListOutdated(builtFrom: PlanSnapshot | null, planned: PlanSnapshot): boolean {
  if (!isBuilt(builtFrom)) return false;
  const ids = Object.keys(planned);
  return ids.length !== Object.keys(builtFrom).length || ids.some((id) => !(id in builtFrom) || builtFrom[id] !== planned[id]);
}

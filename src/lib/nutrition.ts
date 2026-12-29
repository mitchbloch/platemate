import type { Ingredient, NutritionInfo } from "./types";
import { NUTRITION_THRESHOLDS, DAILY_LIMITS } from "./types";

// ── Per serving ──

export type FlagLevel = "ok" | "warning" | "danger";
export type TrackedNutrient = keyof typeof NUTRITION_THRESHOLDS;

const TRACKED: TrackedNutrient[] = ["cholesterol", "saturatedFat", "sodium"];

export const NUTRIENT_DISPLAY: Record<TrackedNutrient, { label: string; short: string; unit: "mg" | "g" }> = {
  cholesterol: { label: "Cholesterol", short: "Chol", unit: "mg" },
  saturatedFat: { label: "Saturated fat", short: "Sat fat", unit: "g" },
  sodium: { label: "Sodium", short: "Sodium", unit: "mg" },
};

export interface NutrientLevel {
  nutrient: TrackedNutrient;
  value: number;
  level: FlagLevel;
}

function levelOf(nutrient: TrackedNutrient, value: number): FlagLevel {
  const { warning, danger } = NUTRITION_THRESHOLDS[nutrient];
  if (value >= danger) return "danger";
  return value >= warning ? "warning" : "ok";
}

/** Cholesterol, saturated fat and sodium per serving, each with its level */
export function nutrientLevels(nutrition: NutritionInfo): NutrientLevel[] {
  return TRACKED.map((nutrient) => ({
    nutrient,
    value: nutrition[nutrient],
    level: levelOf(nutrient, nutrition[nutrient]),
  }));
}

/** Only the nutrients that are moderate or high */
export function getNutritionFlags(nutrition: NutritionInfo): NutrientLevel[] {
  return nutrientLevels(nutrition).filter((n) => n.level !== "ok");
}

/** Whole milligrams, grams to one decimal. Never 18.800000000000004. */
function roundTo(unit: "mg" | "g", value: number): number {
  return unit === "mg" ? Math.round(value) : Math.round(value * 10) / 10;
}

/** "1,240 mg", "6.5 g" */
export function formatNutrient(nutrient: TrackedNutrient, value: number): string {
  const { unit } = NUTRIENT_DISPLAY[nutrient];
  return `${roundTo(unit, value).toLocaleString("en-US")} ${unit}`;
}

// ── Editing a recipe ──

/** Per-serving values when the same dish is divided into a different number
 *  of servings: 4 → 2 doubles them. */
export function scaleNutrition(nutrition: NutritionInfo, from: number, to: number): NutritionInfo {
  if (!(from > 0) || !(to > 0) || from === to) return nutrition;
  const mg = (v: number) => roundTo("mg", (v * from) / to);
  const g = (v: number) => roundTo("g", (v * from) / to);
  return {
    calories: mg(nutrition.calories), // whole numbers, like mg
    protein: g(nutrition.protein),
    carbs: g(nutrition.carbs),
    fat: g(nutrition.fat),
    saturatedFat: g(nutrition.saturatedFat),
    cholesterol: mg(nutrition.cholesterol),
    fiber: g(nutrition.fiber),
    sodium: mg(nutrition.sodium),
  };
}

/** What nutrition depends on: names and amounts (times `factor`), in any order */
function ingredientKey(ingredients: Ingredient[], factor = 1): string {
  const text = (value: string | null) => (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const amount = (quantity: number | null) => (quantity === null ? null : Math.round(quantity * factor * 100) / 100);
  return JSON.stringify(ingredients.map((i) => JSON.stringify([text(i.name), amount(i.quantity), text(i.unit)])).sort());
}

/** How an edit changes the recipe's nutrition: new servings rescale it, new
 *  ingredients make it out of date. Empty when neither applies, or when both
 *  grew together: a doubled recipe has the same nutrition per serving. */
export function nutritionEdits(
  current: { servings: number; ingredients: Ingredient[]; nutrition: NutritionInfo | null },
  updates: { servings?: number; ingredients?: Ingredient[] },
): { nutrition?: NutritionInfo; nutritionStale?: true } {
  if (!current.nutrition) return {};
  const { servings = current.servings, ingredients = current.ingredients } = updates;
  if (
    servings !== current.servings &&
    ingredientKey(ingredients) !== ingredientKey(current.ingredients) &&
    ingredientKey(ingredients) === ingredientKey(current.ingredients, servings / current.servings)
  ) {
    return {};
  }
  const edits: { nutrition?: NutritionInfo; nutritionStale?: true } = {};
  if (servings !== current.servings) {
    edits.nutrition = scaleNutrition(current.nutrition, current.servings, servings);
  }
  if (ingredientKey(ingredients) !== ingredientKey(current.ingredients)) {
    edits.nutritionStale = true;
  }
  return edits;
}

// ── Per week ──

/** An assumption, not a guideline: a planned meal is taken as 40% of a day's
 *  intake, whichever meal it is. */
export const MAIN_MEAL_SHARE = 0.4;
/** From this share of the budget, a nutrient is "close" */
const CLOSE_TO_BUDGET = 0.85;

export interface PlannedNutrition {
  nutrition: NutritionInfo | null;
  servings: number;
}

export interface WeeklyNutrient {
  nutrient: TrackedNutrient;
  /** What one person gets from the planned meals */
  perPerson: number;
  budget: number;
  status: "ok" | "close" | "over";
  /** Portions per person that are high in this nutrient on their own */
  highPortions: number;
}

/**
 * What the week's planned meals add up to for one person, assuming the
 * household eats every serving. The budget covers the same portions, so it
 * says nothing about meals that aren't planned here.
 *
 * Meals without nutrition are left out of both sides; `counted` says how many
 * were included. A meal without a usable serving count is taken as one
 * portion each and reported in `unknownServings`.
 */
export function weeklyNutritionSummary(
  meals: PlannedNutrition[],
  householdSize: number,
): { nutrients: WeeklyNutrient[]; counted: number; unknownServings: number } {
  const known = meals.filter((m): m is PlannedNutrition & { nutrition: NutritionInfo } => m.nutrition !== null);
  const portions = known.map((m) => ({
    nutrition: m.nutrition,
    perPerson: m.servings > 0 ? m.servings / householdSize : 1,
  }));
  const totalPortions = portions.reduce((sum, p) => sum + p.perPerson, 0);

  const nutrients = TRACKED.map((nutrient): WeeklyNutrient => {
    const perPerson = portions.reduce((sum, p) => sum + p.nutrition[nutrient] * p.perPerson, 0);
    const budget = DAILY_LIMITS[nutrient] * MAIN_MEAL_SHARE * totalPortions;
    return {
      nutrient,
      perPerson,
      budget,
      status: perPerson > budget ? "over" : totalPortions > 0 && perPerson >= budget * CLOSE_TO_BUDGET ? "close" : "ok",
      highPortions: portions.reduce(
        (sum, p) => sum + (levelOf(nutrient, p.nutrition[nutrient]) === "danger" ? p.perPerson : 0),
        0,
      ),
    };
  });

  return { nutrients, counted: known.length, unknownServings: known.filter((m) => !(m.servings > 0)).length };
}

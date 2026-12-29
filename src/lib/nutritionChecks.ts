import type { DietaryFlag, Ingredient, NutritionInfo } from "./types";
import { getNutritionFlags } from "./nutrition";

/** The parts of a recipe that say whether its numbers can be trusted */
export interface NutritionSource {
  nutrition: NutritionInfo | null;
  ingredients: Pick<Ingredient, "name" | "category">[];
  nutritionStale?: boolean;
}

const DAIRY_OR_EGG = /\b(eggs?|butter|ghee|cream|cheese)\b/i;
// Sold with meat, fish or dairy, but with no cholesterol worth mentioning
const NO_CHOLESTEROL =
  /\b(vegan|plant[- ]based|tofu|tempeh|seitan|egg whites?|broth|stock|bouillon|(?:fish|oyster) sauce)\b/i;
// "Peanut butter", "coconut cream". Not checked for meat: chicken apple
// sausage is still sausage.
const PLANT_DAIRY =
  /\b(non[- ]?dairy|dairy[- ]free|almond|cashew|peanut|nut|seed|sunflower|coconut|oat|soy|rice|hemp|cocoa|shea|apple|pumpkin|cream of tartar|butter (?:beans?|lettuce))\b/i;

function hasCholesterol({ name, category }: Pick<Ingredient, "name" | "category">): boolean {
  if (NO_CHOLESTEROL.test(name)) return false;
  if (category === "meat" || category === "seafood") return true;
  return (category === "dairy" || DAIRY_OR_EGG.test(name)) && !PLANT_DAIRY.test(name);
}

// More than any normal serving: usually the whole recipe read as one serving
const MAX_PER_SERVING = [
  ["calories", 2500, "Calories"],
  ["sodium", 5000, "Sodium"],
  ["cholesterol", 1000, "Cholesterol"],
  ["saturatedFat", 60, "Saturated fat"],
] as const;

/** Reasons to doubt a recipe's nutrition, in words for the recipe page.
 *  Computed on read, so it covers every saved recipe. Empty means the numbers
 *  are plausible, not that they are right. */
export function nutritionWarnings({ nutrition: n, ingredients, nutritionStale }: NutritionSource): string[] {
  if (!n) return ["No nutrition data"];
  const warnings: string[] = [];
  if (nutritionStale) warnings.push("The ingredients changed after this was estimated");
  if (Object.values(n).every((value) => value === 0)) return [...warnings, "Every value is 0"];

  for (const [key, max, label] of MAX_PER_SERVING) {
    if (n[key] > max) warnings.push(`${label} looks too high for one serving`);
  }
  if (n.saturatedFat > n.fat) warnings.push("Saturated fat is higher than total fat");
  const fromMacros = 4 * n.protein + 4 * n.carbs + 9 * n.fat;
  if (n.calories >= 100 && Math.abs(n.calories - fromMacros) > n.calories * 0.25) {
    warnings.push("Calories don't match the protein, carbs and fat");
  }
  const source = n.cholesterol === 0 ? ingredients.find(hasCholesterol) : undefined;
  if (source) warnings.push(`0 mg cholesterol, but it contains ${source.name}`);
  if (n.sodium === 0 && ingredients.length > 3) warnings.push("0 mg sodium is unlikely with this many ingredients");
  return warnings;
}

/** The "low" claims, at the FDA's per-serving levels (21 CFR 101.61, 101.62) */
function deriveNutrientFlags(n: NutritionInfo): DietaryFlag[] {
  const flags: DietaryFlag[] = [];
  if (n.sodium <= 140) flags.push("low-sodium");
  if (n.cholesterol <= 20 && n.saturatedFat <= 2) flags.push("low-cholesterol");
  return flags;
}

/** Dietary labels with the two nutrition ones taken from the numbers instead
 *  of the stored or generated value. Doubtful numbers earn neither. */
export function withNutrientFlags(flags: DietaryFlag[], source: NutritionSource): DietaryFlag[] {
  const others = flags.filter((f) => f !== "low-sodium" && f !== "low-cholesterol");
  if (!source.nutrition || nutritionWarnings(source).length > 0) return others;
  return [...others, ...deriveNutrientFlags(source.nutrition)];
}

/** Sort order for "Heart-healthy first": fewest flags, then least saturated
 *  fat. Doubtful numbers go last: a wrong 0 must not look like the best pick. */
export function compareHeartHealthy(a: NutritionSource, b: NutritionSource): number {
  const key = (r: NutritionSource) =>
    r.nutrition && nutritionWarnings(r).length === 0
      ? [0, getNutritionFlags(r.nutrition).length, r.nutrition.saturatedFat]
      : [1, 0, 0];
  const [ka, kb] = [key(a), key(b)];
  return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2];
}

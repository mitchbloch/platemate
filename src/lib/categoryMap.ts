import type { GroceryDisplayCategory, IngredientCategory } from "./types";

export const INGREDIENT_TO_GROCERY_CATEGORY: Record<IngredientCategory, GroceryDisplayCategory> = {
  meat: "Protein",
  seafood: "Protein",
  produce: "Produce",
  dairy: "Dairy",
  grain: "Pantry",
  canned: "Pantry",
  spice: "Pantry",
  "oil-vinegar": "Pantry",
  condiment: "Pantry",
  frozen: "Frozen",
  other: "Other",
};

/**
 * Map GroceryDisplayCategory back to an IngredientCategory for DB storage.
 * The DB column uses IngredientCategory values.
 */
const VALID_INGREDIENT_CATEGORIES = new Set<string>([
  "produce", "meat", "seafood", "dairy", "grain",
  "canned", "spice", "oil-vinegar", "condiment", "frozen", "other",
]);

export function categoryToDb(category: string): IngredientCategory {
  // Already a valid IngredientCategory — pass through
  if (VALID_INGREDIENT_CATEGORIES.has(category)) {
    return category as IngredientCategory;
  }
  // GroceryDisplayCategory → IngredientCategory (case-insensitive so the
  // capitalized labels from GROCERY_CATEGORY_LABELS round-trip correctly;
  // without lowercasing, "Protein"/"Produce"/etc. fall through and every
  // manual add/edit gets stored as "other").
  const map: Record<string, IngredientCategory> = {
    protein: "meat",
    produce: "produce",
    dairy: "dairy",
    pantry: "grain",
    frozen: "frozen",
    snacks: "other",
    other: "other",
  };
  return map[category.toLowerCase()] ?? "other";
}

export const GROCERY_CATEGORY_LABELS: Record<GroceryDisplayCategory, string> = {
  Protein: "Protein",
  Produce: "Produce",
  Dairy: "Dairy",
  Pantry: "Pantry",
  Frozen: "Frozen",
  Other: "Other",
};

/** The order until a household picks its own (see grocerySections.ts) */
export const GROCERY_CATEGORY_ORDER: GroceryDisplayCategory[] = [
  "Protein",
  "Produce",
  "Dairy",
  "Pantry",
  "Frozen",
  "Other",
];

/** Canonical section for any casing ("produce", "PRODUCE" → "Produce"), or
 *  null when the value isn't a section at all. Older pinned rows and API
 *  callers used mixed casing; the DAL normalizes through this. */
export function toGroceryDisplayCategory(value: string): GroceryDisplayCategory | null {
  const lower = value.trim().toLowerCase();
  return GROCERY_CATEGORY_ORDER.find((c) => c.toLowerCase() === lower) ?? null;
}

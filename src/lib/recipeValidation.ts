import { normalizeShoppingName } from "./shoppingName";
import type {
  CuisineType,
  DietaryFlag,
  DifficultyLevel,
  Ingredient,
  IngredientCategory,
  MealType,
  NutritionInfo,
  ParsedRecipe,
  Recipe,
} from "./types";

// ── Enum lists (single source of truth for parser + validation) ──

export const CUISINES: readonly CuisineType[] = ["american", "italian", "mexican", "asian", "mediterranean", "indian", "middle-eastern", "french", "other"];
export const MEAL_TYPES: readonly MealType[] = ["breakfast", "lunch", "dinner", "snacks"];
export const DIFFICULTIES: readonly DifficultyLevel[] = ["easy", "medium", "hard"];
export const INGREDIENT_CATEGORIES: readonly IngredientCategory[] = ["produce", "meat", "seafood", "dairy", "grain", "canned", "spice", "oil-vinegar", "condiment", "frozen", "other"];
export const DIETARY_FLAGS: readonly DietaryFlag[] = ["vegetarian", "vegan", "gluten-free", "dairy-free", "nut-free", "shellfish-free", "low-sodium", "low-cholesterol"];

export const NUTRITION_KEYS = ["calories", "protein", "carbs", "fat", "saturatedFat", "cholesterol", "fiber", "sodium"] as const satisfies readonly (keyof NutritionInfo)[];

// ── Size limits ──

const LIMITS = {
  title: 200, description: 2000,
  ingredients: 100, name: 120, unit: 60, preparation: 300, raw: 300,
  instructions: 100, step: 2000,
  tags: 30, tag: 40,
};
type Limits = typeof LIMITS;
const MAX_RECIPE_SERVINGS = 1000;
const MAX_MINUTES = 100_000;
const MAX_URL_LENGTH = 2048;

type SizedFields = Pick<Recipe, "title" | "description" | "ingredients" | "instructions" | "tags">;

/** The editor sends every field on each save, so a recipe saved before the
 *  limits existed may keep the sizes it has. It just can't grow. */
function limitsFor(stored?: SizedFields): Limits {
  if (!stored) return LIMITS;
  const longest = (limit: number, texts: (string | null)[]) => texts.reduce((max, text) => Math.max(max, text?.length ?? 0), limit);
  const { ingredients, instructions, tags } = stored;
  return {
    title: longest(LIMITS.title, [stored.title]),
    description: longest(LIMITS.description, [stored.description]),
    ingredients: Math.max(LIMITS.ingredients, ingredients.length),
    name: longest(LIMITS.name, ingredients.map((i) => i.name)),
    unit: longest(LIMITS.unit, ingredients.map((i) => i.unit)),
    preparation: longest(LIMITS.preparation, ingredients.map((i) => i.preparation)),
    raw: longest(LIMITS.raw, ingredients.map((i) => i.raw)),
    instructions: Math.max(LIMITS.instructions, instructions.length),
    step: longest(LIMITS.step, instructions),
    tags: Math.max(LIMITS.tags, tags.length),
    tag: longest(LIMITS.tag, tags),
  };
}

/** Cut to a length without leaving half an emoji, which can't be stored */
const shorten = (text: string, max: number) => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");

const tooLong = (what: string, limit: number) => `${what} is too long (${limit.toLocaleString("en-US")} characters at most)`;

// ── Coercion helpers (used for untrusted Claude output and stored rows) ──

/** Coerce a value to one of the allowed enum members, or the fallback. */
export function asEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Coerce a value to a finite non-negative number, or the fallback. */
export function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

/** A web address as given, or null for anything else ("javascript:", "data:") */
export function httpUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) return null;
  try {
    return ["http:", "https:"].includes(new URL(value).protocol) ? value.trim() : null;
  } catch {
    return null;
  }
}

/** Complete nutrition or none: a missing value read as 0 would look healthy */
function cleanNutrition(value: unknown): NutritionInfo | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const entries = NUTRITION_KEYS.map((key) => [key, asNumber(v[key], NaN)] as const);
  return entries.some(([, amount]) => Number.isNaN(amount)) ? null : (Object.fromEntries(entries) as unknown as NutritionInfo);
}

function onlyStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function cleanDietaryFlags(value: unknown): DietaryFlag[] {
  return onlyStrings(value).filter((f): f is DietaryFlag => isEnum(f, DIETARY_FLAGS));
}

function cleanStoredIngredient(value: unknown): Ingredient[] {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v.name !== "string") return [];
  const structured = {
    name: v.name,
    quantity: typeof v.quantity === "number" && Number.isFinite(v.quantity) ? v.quantity : null,
    unit: asStringOrNull(v.unit),
    preparation: asStringOrNull(v.preparation),
  };
  return [{
    ...structured,
    category: asEnum(v.category, INGREDIENT_CATEGORIES, "other"),
    raw: typeof v.raw === "string" ? v.raw : ingredientRaw(structured),
    ...("shoppingName" in v ? { shoppingName: asStringOrNull(v.shoppingName) } : {}),
  }];
}

/** A recipe as read from the database, made safe to show. Rows can be written
 *  around the API and copied to other households through shared links, so one
 *  bad row must not break a page. */
export function cleanStoredRecipe(v: Record<string, unknown>): Omit<Recipe, "id" | "householdId" | "nutritionStale" | "createdAt" | "updatedAt"> {
  return {
    title: asStringOrNull(v.title) ?? "Untitled recipe",
    sourceUrl: httpUrl(v.sourceUrl),
    sourceName: asStringOrNull(v.sourceName),
    description: asStringOrNull(v.description),
    cuisine: asEnum(v.cuisine, CUISINES, "other"),
    mealType: asEnum(v.mealType, MEAL_TYPES, "dinner"),
    difficulty: asEnum(v.difficulty, DIFFICULTIES, "medium"),
    servings: Math.max(1, asNumber(v.servings, 1)),
    totalTimeMinutes: typeof v.totalTimeMinutes === "number" ? v.totalTimeMinutes : null,
    ingredients: Array.isArray(v.ingredients) ? v.ingredients.flatMap(cleanStoredIngredient) : [],
    instructions: onlyStrings(v.instructions),
    nutrition: cleanNutrition(v.nutrition),
    dietaryFlags: cleanDietaryFlags(v.dietaryFlags),
    tags: onlyStrings(v.tags),
    imageUrl: httpUrl(v.imageUrl),
    isSlowCooker: v.isSlowCooker === true,
  };
}

/** Rebuild the display line for an ingredient from its structured fields. */
export function ingredientRaw(ing: Pick<Ingredient, "quantity" | "unit" | "name" | "preparation">): string {
  const head = [ing.quantity ?? "", ing.unit ?? "", ing.name].map((s) => String(s).trim()).filter(Boolean).join(" ");
  return ing.preparation?.trim() ? `${head}, ${ing.preparation.trim()}` : head;
}

// ── User-edit validation (strict: reject, don't coerce) ──

/** The fields a user may change through the editor. */
export type RecipeUpdates = Partial<
  Pick<
    ParsedRecipe,
    | "title"
    | "description"
    | "cuisine"
    | "mealType"
    | "difficulty"
    | "servings"
    | "totalTimeMinutes"
    | "ingredients"
    | "instructions"
    | "tags"
    | "isSlowCooker"
  >
>;

export type ValidationResult =
  | { ok: true; updates: RecipeUpdates }
  | { ok: false; error: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function isEnum<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && allowed.includes(value as T);
}

function validateIngredient(value: unknown, index: number, limits: Limits): Ingredient | string {
  if (!value || typeof value !== "object") return `Ingredient ${index + 1} is malformed`;
  const v = value as Record<string, unknown>;
  const name = typeof v.name === "string" ? v.name.trim() : "";
  if (!name) return `Ingredient ${index + 1} needs a name`;
  if (name.length > limits.name) return tooLong(`Ingredient ${index + 1}'s name`, limits.name);

  let quantity: number | null = null;
  if (v.quantity !== null && v.quantity !== undefined) {
    if (typeof v.quantity !== "number" || !Number.isFinite(v.quantity) || v.quantity < 0) {
      return `Ingredient "${name}" has an invalid quantity`;
    }
    quantity = v.quantity;
  }
  if (v.unit !== null && v.unit !== undefined && typeof v.unit !== "string") {
    return `Ingredient "${name}" has an invalid unit`;
  }
  if (v.preparation !== null && v.preparation !== undefined && typeof v.preparation !== "string") {
    return `Ingredient "${name}" has invalid preparation notes`;
  }
  if (!isEnum(v.category, INGREDIENT_CATEGORIES)) {
    return `Ingredient "${name}" has an invalid category`;
  }

  if (v.shoppingName !== undefined && v.shoppingName !== null && typeof v.shoppingName !== "string") {
    return `Ingredient "${name}" has an invalid shopping name`;
  }

  const unit = typeof v.unit === "string" && v.unit.trim() ? v.unit.trim() : null;
  const preparation = typeof v.preparation === "string" && v.preparation.trim() ? v.preparation.trim() : null;
  if (unit && unit.length > limits.unit) return tooLong(`Ingredient ${index + 1}'s unit`, limits.unit);
  if (preparation && preparation.length > limits.preparation) {
    return tooLong(`Ingredient ${index + 1}'s preparation`, limits.preparation);
  }
  const structured = { name, quantity, unit, preparation };
  const ingredient: Ingredient = {
    ...structured,
    category: v.category,
    // Not editable, so shortened rather than refused
    raw: shorten(typeof v.raw === "string" && v.raw.trim() ? v.raw.trim() : ingredientRaw(structured), limits.raw),
  };
  // Only carry the key when the caller sent it: older recipes have no
  // shoppingName and the merge falls back to the display name.
  if ("shoppingName" in v) ingredient.shoppingName = normalizeShoppingName(v.shoppingName);
  return ingredient;
}

/**
 * Validate a recipe edit payload. Only known editable keys are read; anything
 * else in the body (household_id, nutrition, ...) is ignored. Invalid values
 * are rejected with a message the UI can show — never silently coerced, since
 * a coerced edit is exactly the "I saved X and got Y" bug this exists to stop.
 * Pass the saved recipe so one that is already over a limit stays editable.
 */
export function validateRecipeUpdate(body: unknown, stored?: SizedFields): ValidationResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid request body");
  const b = body as Record<string, unknown>;
  const updates: RecipeUpdates = {};
  const limits = limitsFor(stored);

  if ("title" in b) {
    if (typeof b.title !== "string" || !b.title.trim()) return fail("Title is required");
    updates.title = b.title.trim();
    if (updates.title.length > limits.title) return fail(tooLong("Title", limits.title));
  }
  if ("description" in b) {
    if (b.description !== null && typeof b.description !== "string") return fail("Description must be text");
    updates.description = typeof b.description === "string" && b.description.trim() ? b.description.trim() : null;
    if ((updates.description?.length ?? 0) > limits.description) return fail(tooLong("Description", limits.description));
  }
  if ("cuisine" in b) {
    if (!isEnum(b.cuisine, CUISINES)) return fail("Invalid cuisine");
    updates.cuisine = b.cuisine;
  }
  if ("mealType" in b) {
    if (!isEnum(b.mealType, MEAL_TYPES)) return fail("Invalid meal type");
    updates.mealType = b.mealType;
  }
  if ("difficulty" in b) {
    if (!isEnum(b.difficulty, DIFFICULTIES)) return fail("Invalid difficulty");
    updates.difficulty = b.difficulty;
  }
  if ("servings" in b) {
    if (typeof b.servings !== "number" || !Number.isInteger(b.servings) || b.servings < 1) {
      return fail("Servings must be a whole number of at least 1");
    }
    if (b.servings > MAX_RECIPE_SERVINGS) return fail("Servings can be at most 1,000");
    updates.servings = b.servings;
  }
  if ("totalTimeMinutes" in b) {
    if (b.totalTimeMinutes !== null) {
      if (typeof b.totalTimeMinutes !== "number" || !Number.isInteger(b.totalTimeMinutes) || b.totalTimeMinutes < 0) {
        return fail("Total time must be a whole number of minutes");
      }
      if (b.totalTimeMinutes > MAX_MINUTES) return fail("Total time can be at most 100,000 minutes");
    }
    updates.totalTimeMinutes = b.totalTimeMinutes as number | null;
  }
  if ("ingredients" in b) {
    if (!Array.isArray(b.ingredients)) return fail("Ingredients must be a list");
    if (b.ingredients.length > limits.ingredients) return fail(`A recipe can have at most ${limits.ingredients} ingredients`);
    const ingredients: Ingredient[] = [];
    for (let i = 0; i < b.ingredients.length; i++) {
      const result = validateIngredient(b.ingredients[i], i, limits);
      if (typeof result === "string") return fail(result);
      ingredients.push(result);
    }
    if (ingredients.length === 0) return fail("A recipe needs at least one ingredient");
    updates.ingredients = ingredients;
  }
  if ("instructions" in b) {
    if (!Array.isArray(b.instructions) || b.instructions.some((s) => typeof s !== "string")) {
      return fail("Instructions must be a list of steps");
    }
    const instructions = (b.instructions as string[]).map((s) => s.trim()).filter(Boolean);
    if (instructions.length === 0) return fail("A recipe needs at least one instruction step");
    if (instructions.length > limits.instructions) return fail(`A recipe can have at most ${limits.instructions} steps`);
    const longStep = instructions.findIndex((s) => s.length > limits.step);
    if (longStep >= 0) return fail(tooLong(`Step ${longStep + 1}`, limits.step));
    updates.instructions = instructions;
  }
  if ("tags" in b) {
    if (!Array.isArray(b.tags) || b.tags.some((t) => typeof t !== "string")) return fail("Tags must be a list");
    const tags = [...new Set((b.tags as string[]).map((t) => t.trim()).filter(Boolean))];
    if (tags.length > limits.tags) return fail(`A recipe can have at most ${limits.tags} tags`);
    const longTag = tags.findIndex((t) => t.length > limits.tag);
    if (longTag >= 0) return fail(tooLong(`Tag ${longTag + 1}`, limits.tag));
    updates.tags = tags;
  }
  if ("isSlowCooker" in b) {
    if (typeof b.isSlowCooker !== "boolean") return fail("Slow cooker flag must be true or false");
    updates.isSlowCooker = b.isSlowCooker;
  }

  if (Object.keys(updates).length === 0) return fail("Nothing to update");
  return { ok: true, updates };
}

/** What a new recipe is saved with */
export type NewRecipe = Omit<ParsedRecipe, "nutrition"> & {
  nutrition: NutritionInfo | null;
  sourceUrl: string | null;
  nutritionStale: boolean;
};

/**
 * Validate a new recipe. What the user can edit is rejected with a message,
 * as above; the rest (source, image, nutrition, labels) is cleaned, since
 * they could do nothing about an error there.
 */
export function validateRecipeCreate(body: unknown): { ok: true; recipe: NewRecipe } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid request body");
  const b = body as Record<string, unknown>;
  // Named so that a missing one is rejected instead of skipped
  const result = validateRecipeUpdate({ ...b, title: b.title, ingredients: b.ingredients, instructions: b.instructions });
  if (!result.ok) return result;
  const { title, ingredients, instructions, ...rest } = result.updates;
  return {
    ok: true,
    recipe: {
      title: title!,
      ingredients: ingredients!,
      instructions: instructions!,
      description: rest.description ?? null,
      cuisine: rest.cuisine ?? "other",
      mealType: rest.mealType ?? "dinner",
      difficulty: rest.difficulty ?? "medium",
      servings: rest.servings ?? 4,
      totalTimeMinutes: rest.totalTimeMinutes ?? null,
      tags: rest.tags ?? [],
      isSlowCooker: rest.isSlowCooker ?? false,
      nutrition: cleanNutrition(b.nutrition),
      nutritionStale: b.nutritionStale === true,
      dietaryFlags: cleanDietaryFlags(b.dietaryFlags),
      sourceName: typeof b.sourceName === "string" ? asStringOrNull(shorten(b.sourceName, LIMITS.title)) : null,
      sourceUrl: httpUrl(b.sourceUrl),
      imageUrl: httpUrl(b.imageUrl),
    },
  };
}

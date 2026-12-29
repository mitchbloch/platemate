import { INGREDIENT_TO_GROCERY_CATEGORY, GROCERY_CATEGORY_ORDER } from "./categoryMap";
import type {
  GroceryDisplayCategory,
  Ingredient,
  MealPlanRecipe,
  MergedIngredient,
  Recipe,
} from "./types";

// ── Unit Normalization ──

const UNIT_ALIASES: Record<string, string> = {
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tbsps: "tbsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
  tsps: "tsp",
  ounce: "oz",
  ounces: "oz",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  cup: "cup",
  cups: "cup",
  clove: "clove",
  cloves: "clove",
  can: "can",
  cans: "can",
  bunch: "bunch",
  bunches: "bunch",
  head: "head",
  heads: "head",
  piece: "piece",
  pieces: "piece",
  slice: "slice",
  slices: "slice",
  stalk: "stalk",
  stalks: "stalk",
  sprig: "sprig",
  sprigs: "sprig",
  pinch: "pinch",
  pinches: "pinch",
  dash: "dash",
  dashes: "dash",
  quart: "qt",
  quarts: "qt",
  pint: "pt",
  pints: "pt",
  gallon: "gal",
  gallons: "gal",
  liter: "L",
  liters: "L",
  milliliter: "mL",
  milliliters: "mL",
  ml: "mL",
  gram: "g",
  grams: "g",
  kilogram: "kg",
  kilograms: "kg",
  "fluid ounce": "fl oz",
  "fluid ounces": "fl oz",
  floz: "fl oz",
  package: "package",
  packages: "package",
  pkg: "package",
  jar: "jar",
  jars: "jar",
  bottle: "bottle",
  bottles: "bottle",
  bag: "bag",
  bags: "bag",
  box: "box",
  boxes: "box",
  container: "container",
  containers: "container",
  stick: "stick",
  sticks: "stick",
  handful: "handful",
  handfuls: "handful",
};

// ── Unit Families (for cross-unit merging) ──
// Same ingredient in different units of the same family should merge into one
// list item ("2 tbsp butter" + "1/2 cup butter" → "10 tbsp butter"), not two.
// "oz" is deliberately weight-only: bare "oz" on liquids is ambiguous, and
// keeping it out of the volume family means we never mis-convert it.

const VOLUME_IN_TSP: Record<string, number> = {
  tsp: 1,
  tbsp: 3,
  "fl oz": 6,
  cup: 48,
  pt: 96,
  qt: 192,
  gal: 768,
  mL: 0.202884,
  L: 202.884,
};

const WEIGHT_IN_G: Record<string, number> = {
  g: 1,
  kg: 1000,
  oz: 28.3495,
  lb: 453.592,
};

export type UnitFamily = "volume" | "weight";

export function unitFamily(unit: string | null): UnitFamily | null {
  if (!unit) return null;
  if (unit in VOLUME_IN_TSP) return "volume";
  if (unit in WEIGHT_IN_G) return "weight";
  return null;
}

function familyTable(family: UnitFamily): Record<string, number> {
  return family === "volume" ? VOLUME_IN_TSP : WEIGHT_IN_G;
}

/** What an amount is measured in: amounts with the same measure can be added. */
export function measureOf(unit: string | null): string {
  const normalized = normalizeUnit(unit);
  return unitFamily(normalized) ?? normalized ?? "";
}

/** Pick a readable display unit for a converted total: the largest unit that
 *  appeared among the merged items where the total is still >= 1. */
function pickDisplayUnit(units: string[], totalInBase: number, table: Record<string, number>): string {
  const unique = [...new Set(units)].sort((a, b) => table[a] - table[b]);
  for (let i = unique.length - 1; i >= 0; i--) {
    if (totalInBase / table[unique[i]] >= 1) return unique[i];
  }
  return unique[0];
}

/**
 * Sum two quantities whose units are in the same family, converting as needed.
 * Returns null when the units are not convertible into each other.
 */
export function sumConvertibleQuantities(
  a: { quantity: number; unit: string },
  b: { quantity: number; unit: string },
): { quantity: number; unit: string } | null {
  const family = unitFamily(a.unit);
  if (family === null || unitFamily(b.unit) !== family) return null;
  const table = familyTable(family);
  const totalInBase = a.quantity * table[a.unit] + b.quantity * table[b.unit];
  const unit = pickDisplayUnit([a.unit, b.unit], totalInBase, table);
  return { quantity: Math.round((totalInBase / table[unit]) * 100) / 100, unit };
}

// "3 large eggs" and "2 whole eggs" are counts: 5 eggs
const COUNT_ONLY_UNITS = new Set(["whole", "each", "small", "medium", "large", "extra large", "extra-large"]);

export function normalizeUnit(unit: string | null): string | null {
  if (!unit) return null;
  const lower = unit.toLowerCase().trim();
  if (!lower || COUNT_ONLY_UNITS.has(lower)) return null;
  return UNIT_ALIASES[lower] ?? lower;
}

// ── Name Normalization ──

// Plurals ending in -ves whose singular ends in -ve (strip only the 's')
const VES_TO_VE = new Set(["olives", "chives", "cloves", "endives"]);

// Common trailing plurals that are safe to strip
const PLURAL_EXCEPTIONS = new Set([
  "hummus",
  "couscous",
  "asparagus",
  "molasses",
  "swiss",
  "lemongrass",
]);

// Fat-level / marketing percentages on dairy never change what you buy:
// "100% greek yogurt", "2% milk". Scoped to dairy words on purpose — the
// percentage on "70% dark chocolate" or "5% vinegar" IS the product.
const PERCENT_TOKEN = /\b\d+(?:\.\d+)?\s*%\s*/g;
const DAIRY_WORD = /\b(?:milk|yogurt|yoghurt|cream|kefir|cottage cheese)s?\b/;
// Fat-level words on dairy: one carton covers "whole" and "2%" alike.
// Only applied when DAIRY_WORD matches — "light brown sugar" keeps "light" —
// and only to names the rules have to judge themselves (see
// NormalizeOptions.trustFatLevel): a canonical shoppingName already encodes
// whether the recipe depends on the fat level.
const DAIRY_FAT_WORD = /\b(?:nonfat|lowfat|fullfat|fatfree|reducedfat|skim|skimmed|whole|light|lite)\b\s*/g;

export interface NormalizeOptions {
  /** Keep dairy fat-level words and percentages instead of stripping them.
   *  Used for canonical shopping names, where Claude has already decided
   *  whether "whole milk" is essential to the recipe. Default false. */
  trustFatLevel?: boolean;
}

// Spelling variants that are the same word. Deliberately excludes regional
// names that are different products (coriander = the spice in US usage).
const SPELLING_VARIANTS: Record<string, string> = {
  yoghurt: "yogurt",
  yoghurts: "yogurts",
  chilli: "chili",
  chillies: "chilies",
  chile: "chili",
  chiles: "chilies",
  aubergine: "eggplant",
  courgette: "zucchini",
};

export function normalizeIngredientName(name: string, options: NormalizeOptions = {}): string {
  const dairyFatAgnostic = !options.trustFatLevel;
  let normalized = name.toLowerCase().trim();

  // Strip parentheticals: "tomatoes (Roma)" → "tomatoes"
  normalized = normalized.replace(/\s*\([^)]*\)/g, "");

  // Dairy only, when the rules have to judge it themselves: drop percent
  // tokens so "100% greek yogurt" and "2% milk" match their plain forms
  if (dairyFatAgnostic && DAIRY_WORD.test(normalized)) {
    normalized = normalized.replace(PERCENT_TOKEN, " ");
  }

  // Unify spellings word by word: "greek yoghurt" → "greek yogurt"
  normalized = normalized
    .split(/\s+/)
    .map((w) => SPELLING_VARIANTS[w] ?? w)
    .join(" ")
    .trim();

  // Strip trailing commas and whitespace
  normalized = normalized.replace(/[,\s]+$/, "");

  // Collapse whitespace
  normalized = normalized.replace(/\s+/g, " ");

  // Normalize hyphens to spaces, then collapse again
  normalized = normalized.replace(/-/g, " ").replace(/\s+/g, " ");

  // Normalize compound word variants: "non fat" → "nonfat", "low fat" → "lowfat", etc.
  const COMPOUND_WORDS: Record<string, string> = {
    "non fat": "nonfat",
    "low fat": "lowfat",
    "full fat": "fullfat",
    "low sodium": "lowsodium",
    "semi sweet": "semisweet",
    "half and half": "halfandhalf",
    "fat free": "fatfree",
    "reduced fat": "reducedfat",
  };
  for (const [spaced, joined] of Object.entries(COMPOUND_WORDS)) {
    normalized = normalized.replace(spaced, joined);
  }

  if (dairyFatAgnostic && DAIRY_WORD.test(normalized)) {
    normalized = normalized.replace(DAIRY_FAT_WORD, "").replace(/\s+/g, " ").trim();
  }

  // Strip trailing 's' for simple plurals, but not words ending in 'ss', 'us', etc.
  if (
    normalized.endsWith("s") &&
    !normalized.endsWith("ss") &&
    !PLURAL_EXCEPTIONS.has(normalized) &&
    normalized.length > 3
  ) {
    // Handle 'ies' → 'y' (e.g., 'berries' → 'berry')
    if (normalized.endsWith("ies")) {
      normalized = normalized.slice(0, -3) + "y";
    }
    // Handle 'oes' → 'o' (e.g., 'tomatoes' → 'tomato', 'potatoes' → 'potato')
    else if (normalized.endsWith("oes")) {
      normalized = normalized.slice(0, -2);
    }
    // Handle 'ves' → 'f' (e.g., 'halves' → 'half'), except words whose
    // singular ends in '-ve' ('olives' → 'olive', not 'olif')
    else if (normalized.endsWith("ves")) {
      const words = normalized.split(" ");
      const last = words[words.length - 1];
      if (VES_TO_VE.has(last)) {
        words[words.length - 1] = last.slice(0, -1);
        normalized = words.join(" ");
      } else {
        normalized = normalized.slice(0, -3) + "f";
      }
    }
    // Simple 's' removal
    else {
      normalized = normalized.slice(0, -1);
    }
  }

  return normalized;
}

// ── Fuzzy Matching: Qualifier Stripping ──

// Modifier words safe to strip for matching purposes. Words that name another
// product stay: fresh, dried, dry, roasted, toasted, sweetened, unsweetened.
// Multi-word qualifiers MUST come before single-word to avoid partial matches.
const MULTI_WORD_QUALIFIERS = [
  "extra virgin",
  "flat leaf",
];

const SINGLE_WORD_QUALIFIERS = new Set([
  "kosher", "sea", "flaky", "coarse", "fine",
  "virgin",
  "organic",
  "unsalted", "salted",
  "raw",
  "curly",
]);

// Count words that recipes sometimes put in the name instead of the unit
// ("3 garlic cloves" vs "3 cloves garlic"). Stripped from the matching key,
// and promoted to the unit during dedup when the item has none.
const COUNT_UNIT_WORDS = new Set([
  "clove", "bunch", "head", "stalk", "sprig", "stick", "slice",
]);

// Whole-name synonyms applied after qualifier stripping — pairs that are the
// same grocery purchase even though the words differ. Deliberately tiny:
// merging here is only safe when the mapping is unambiguous.
const MATCHING_SYNONYMS: Record<string, string> = {
  "yellow onion": "onion",
  scallion: "green onion",
};

// "ground" is only a safe qualifier when the remaining word is a spice/seasoning,
// and not also something else you'd buy: ginger, turmeric and fennel are fresh
// produce without it, and mustard is the condiment.
const GROUND_SAFE_NOUNS = new Set([
  "pepper", "cumin", "cinnamon", "nutmeg",
  "coriander", "cardamom", "clove",
  "allspice", "fenugreek",
  "black pepper", "white pepper",
]);

/**
 * Strip qualifier words from an already-normalized ingredient name to produce
 * a fuzzy matching key.  Display names are preserved separately.
 */
export function stripQualifiers(normalizedName: string): string {
  let result = normalizedName;

  // Strip multi-word qualifiers first (longest match first)
  for (const mw of MULTI_WORD_QUALIFIERS) {
    result = result.replace(new RegExp(`\\b${mw}\\b`, "g"), "");
  }

  // Strip single-word qualifiers
  const words = result.trim().replace(/\s+/g, " ").split(" ");
  const filtered = words.filter((w) => !SINGLE_WORD_QUALIFIERS.has(w));

  // Handle "ground" contextually: only strip if the rest is a spice
  const groundIdx = filtered.indexOf("ground");
  if (groundIdx !== -1) {
    const withoutGround = filtered.filter((_, i) => i !== groundIdx);
    const remainder = withoutGround.join(" ");
    if (GROUND_SAFE_NOUNS.has(remainder)) {
      result = remainder;
    } else {
      result = filtered.join(" ");
    }
  } else {
    result = filtered.join(" ");
  }

  result = result.trim().replace(/\s+/g, " ");

  // Drop a trailing count word ("garlic clove" → "garlic") so name-embedded
  // counts match unit-based ones — but never when it's the whole name
  // ("cloves" the spice stays "clove").
  const resultWords = result.split(" ");
  if (resultWords.length > 1 && COUNT_UNIT_WORDS.has(resultWords[resultWords.length - 1])) {
    result = resultWords.slice(0, -1).join(" ");
  }

  result = MATCHING_SYNONYMS[result] ?? result;

  // If stripping removed everything, fall back to the original
  return result || normalizedName;
}

/**
 * Full fuzzy matching pipeline: normalize name then strip qualifiers.
 */
export function normalizeForMatching(name: string, options: NormalizeOptions = {}): string {
  return stripQualifiers(normalizeIngredientName(name, options));
}

/**
 * Whether a name someone typed (a staple, a pantry item, an item they added)
 * means the ingredient `name` (MergedIngredient.name). A typed "whole milk"
 * covers both "whole milk" and plain "milk"; a typed "milk" only the latter.
 */
export function isSameItem(typed: string, name: string): boolean {
  return normalizeForMatching(typed) === name || normalizeForMatching(typed, { trustFatLevel: true }) === name;
}

/**
 * When two items fuzzy-match and merge, keep the longer (more specific) name
 * as the display name.  e.g., "Extra-virgin olive oil" beats "Olive oil".
 */
export function pickDisplayName(a: string, b: string): string {
  return a.length >= b.length ? a : b;
}

// ── Merging Logic ──

export function canMerge(
  a: { normalizedName: string; unit: string | null },
  b: { normalizedName: string; unit: string | null },
): boolean {
  if (a.normalizedName !== b.normalizedName) return false;
  // Both null → mergeable (unitless items like "salt")
  if (a.unit === null && b.unit === null) return true;
  // Same unit → mergeable
  if (a.unit === b.unit) return true;
  // Different units in the same family (all volume / all weight) → convertible
  const family = unitFamily(a.unit);
  return family !== null && unitFamily(b.unit) === family;
}

export interface MergedQuantity {
  quantity: number | null;
  unit: string | null;
  /** There was an unmeasured amount next to the measured ones. */
  plusSome: boolean;
}

/** Add up amounts of one measure. Unmeasured ones only show as "+ some". */
export function mergeQuantities(
  items: { quantity: number | null; unit: string | null }[],
): MergedQuantity {
  if (items.length === 0) return { quantity: null, unit: null, plusSome: false };

  const measured = items.filter((i): i is { quantity: number; unit: string | null } => i.quantity !== null);
  if (measured.length === 0) return { quantity: null, unit: items[0].unit, plusSome: false };

  const [first, ...rest] = measured;
  let { quantity, unit } = first;
  quantity = Math.round(quantity * 100) / 100;
  const units = new Set(measured.map((i) => i.unit));
  if (units.size === 1) {
    // Round to avoid floating point weirdness (e.g., 0.1 + 0.2)
    quantity = Math.round(rest.reduce((sum, i) => sum + i.quantity, first.quantity) * 100) / 100;
  } else {
    // Mixed units are always of one family here (see the grouping key)
    const table = familyTable(unitFamily(first.unit)!);
    const totalInBase = measured.reduce((sum, i) => sum + i.quantity * table[i.unit as string], 0);
    unit = pickDisplayUnit(measured.map((i) => i.unit as string), totalInBase, table);
    quantity = Math.round((totalInBase / table[unit]) * 100) / 100;
  }
  return { quantity, unit, plusSome: measured.length < items.length };
}

// ── Main Deduplication ──

interface MealWithRecipe {
  meal: MealPlanRecipe;
  recipe: Recipe;
}

interface AccumulatorEntry {
  name: string;
  displayName: string; // keep the first occurrence's casing
  /** True when displayName came from a canonical shoppingName — it wins
   *  over longer-but-branded original names when entries merge. */
  canonicalDisplay: boolean;
  items: { quantity: number | null; unit: string | null }[];
  categories: GroceryDisplayCategory[];
  recipeIds: Set<string>;
}

function combine(into: AccumulatorEntry, from: AccumulatorEntry) {
  if (from.canonicalDisplay && !into.canonicalDisplay) {
    into.displayName = from.displayName;
    into.canonicalDisplay = true;
  } else if (!from.canonicalDisplay && !into.canonicalDisplay) {
    into.displayName = pickDisplayName(into.displayName, from.displayName);
  }
  // canonical + canonical: keep the first (they normalize to the same key)
  into.items.push(...from.items);
  into.categories.push(...from.categories);
  from.recipeIds.forEach((id) => into.recipeIds.add(id));
}

/** The section most recipes put it in; ties go to the earlier section. */
function mostCommonCategory(categories: GroceryDisplayCategory[]): GroceryDisplayCategory {
  const count = (c: GroceryDisplayCategory) => categories.filter((x) => x === c).length;
  return GROCERY_CATEGORY_ORDER.reduce((best, c) => (count(c) > count(best) ? c : best));
}

/** The text an ingredient is matched and named by on the grocery list:
 *  the brand-agnostic shoppingName when the importer produced one, else
 *  the recipe's own ingredient name. */
export function groceryNameFor(ingredient: Pick<Ingredient, "name" | "shoppingName">): {
  text: string;
  canonical: boolean;
} {
  const canonical = ingredient.shoppingName?.trim();
  return canonical ? { text: canonical, canonical: true } : { text: ingredient.name, canonical: false };
}

export function deduplicateIngredients(
  meals: MealWithRecipe[],
): MergedIngredient[] {
  // Key: `${matchingKey}|${measure}` — matchingKey is the qualifier-stripped
  // normalized name so that "kosher salt" and "salt" merge.
  const accumulator = new Map<string, AccumulatorEntry>();

  // The database returns meals in any order; the result must not depend on it
  const ordered = [...meals].sort((a, b) => (a.recipe.id < b.recipe.id ? -1 : a.recipe.id > b.recipe.id ? 1 : 0));
  for (const { meal, recipe } of ordered) {
    // Guard against bad data: a recipe with servings <= 0 would turn every
    // quantity into NaN/Infinity. Fall back to no scaling.
    const servingMultiplier =
      recipe.servings > 0
        ? (meal.servingsOverride ?? recipe.servings) / recipe.servings
        : 1;

    for (const ingredient of recipe.ingredients) {
      const grocery = groceryNameFor(ingredient);
      // A canonical name is Claude's per-recipe judgment (incl. whether the
      // fat level matters); a plain name gets the rules' fat-agnostic default
      const normalizedName = normalizeIngredientName(grocery.text, { trustFatLevel: grocery.canonical });
      const matchingKey = stripQualifiers(normalizedName);
      let normalizedUnit = normalizeUnit(ingredient.unit);

      // "3 garlic cloves" carries its count word in the name — promote it to
      // the unit so it groups with "3 cloves garlic" (unit: clove)
      if (normalizedUnit === null) {
        const nameWords = normalizedName.split(" ");
        const lastWord = nameWords[nameWords.length - 1];
        if (nameWords.length > 1 && COUNT_UNIT_WORDS.has(lastWord)) {
          normalizedUnit = lastWord;
        }
      }
      const adjustedQuantity =
        ingredient.quantity !== null
          ? Math.round(ingredient.quantity * servingMultiplier * 100) / 100
          : null;

      // Units in the same family (volume/weight) group together so they can
      // be converted and summed; other units group by exact unit.
      const key = `${matchingKey}|${measureOf(normalizedUnit)}`;
      const entry: AccumulatorEntry = {
        name: matchingKey,
        displayName: toDisplayName(grocery.text),
        canonicalDisplay: grocery.canonical,
        items: [{ quantity: adjustedQuantity, unit: normalizedUnit }],
        categories: [INGREDIENT_TO_GROCERY_CATEGORY[ingredient.category]],
        recipeIds: new Set([recipe.id]),
      };
      const existing = accumulator.get(key);
      if (existing) combine(existing, entry);
      else accumulator.set(key, entry);
    }
  }

  // "salt" next to "1 tsp salt" is one item: 1 tsp + some
  const isMeasured = (entry: AccumulatorEntry) => entry.items.some((i) => i.quantity !== null);
  for (const [key, entry] of [...accumulator]) {
    if (key !== `${entry.name}|` || isMeasured(entry)) continue;
    const measured = [...accumulator].filter(([, e]) => e.name === entry.name && isMeasured(e));
    if (measured.length === 0) continue;
    combine(measured.sort(([a], [b]) => (a < b ? -1 : 1))[0][1], entry);
    accumulator.delete(key);
  }

  const merged: MergedIngredient[] = [...accumulator].map(([matchKey, entry]) => ({
    name: entry.name,
    matchKey,
    displayName: entry.displayName,
    ...mergeQuantities(entry.items),
    category: mostCommonCategory(entry.categories),
    store: "trader-joes", // default, can be overridden later via ingredients catalog
    recipeIds: Array.from(entry.recipeIds),
  }));

  // Sort by category order, then alphabetically within category
  const categoryOrder = GROCERY_CATEGORY_ORDER;
  merged.sort((a, b) => {
    const catDiff = categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category);
    if (catDiff !== 0) return catDiff;
    return a.displayName.localeCompare(b.displayName) || (a.matchKey < b.matchKey ? -1 : 1);
  });

  return merged;
}

// ── Helpers ──

function toDisplayName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

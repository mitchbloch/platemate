// ── Domain Types ──

export type CuisineType =
  | "american"
  | "italian"
  | "mexican"
  | "asian"
  | "mediterranean"
  | "indian"
  | "middle-eastern"
  | "french"
  | "other";

export type MealType = "breakfast" | "lunch" | "dinner" | "snacks";

export type DifficultyLevel = "easy" | "medium" | "hard";

export interface NutritionInfo {
  calories: number;
  protein: number; // grams
  carbs: number; // grams
  fat: number; // grams
  saturatedFat: number; // grams
  cholesterol: number; // mg
  fiber: number; // grams
  sodium: number; // mg
}

export interface Ingredient {
  name: string;
  quantity: number | null;
  unit: string | null;
  preparation: string | null; // e.g. "diced", "minced"
  category: IngredientCategory;
  raw: string; // original text from recipe
  /** Brand-agnostic grocery name used as the merge key ("greek yogurt").
   *  Absent on recipes imported before Phase 8C until backfilled. */
  shoppingName?: string | null;
}

export type IngredientCategory =
  | "produce"
  | "meat"
  | "seafood"
  | "dairy"
  | "grain"
  | "canned"
  | "spice"
  | "oil-vinegar"
  | "condiment"
  | "frozen"
  | "other";

export interface Recipe {
  id: string;
  householdId: string;
  title: string;
  sourceUrl: string | null;
  sourceName: string | null; // "NYT Cooking", "Stealth Health", etc.
  description: string | null;
  cuisine: CuisineType;
  mealType: MealType;
  difficulty: DifficultyLevel;
  servings: number;
  totalTimeMinutes: number | null;
  ingredients: Ingredient[];
  instructions: string[];
  nutrition: NutritionInfo | null;
  /** The ingredients changed after the nutrition was estimated */
  nutritionStale: boolean;
  dietaryFlags: DietaryFlag[];
  tags: string[];
  imageUrl: string | null;
  isSlowCooker: boolean;
  createdAt: string;
  updatedAt: string;
}

/** What lists of recipes show, search and sort by. Ingredients carry only
 *  what search and the nutrition warnings need. */
export type RecipeSummary = Pick<
  Recipe,
  | "id"
  | "title"
  | "cuisine"
  | "mealType"
  | "servings"
  | "totalTimeMinutes"
  | "nutrition"
  | "nutritionStale"
  | "dietaryFlags"
  | "tags"
  | "isSlowCooker"
> & { ingredients: Pick<Ingredient, "name" | "category">[] };

export interface MealPlan {
  id: string;
  householdId: string;
  weekStart: string; // ISO date string, always a Sunday
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MealPlanRecipe {
  id: string;
  householdId: string;
  mealPlanId: string;
  recipeId: string;
  dayOfWeek: number; // 0=Monday ... 6=Sunday
  mealType: MealType;
  servingsOverride: number | null;
}

export type GroceryListStatus = "edit" | "shop" | "completed";

/** Recipes planned for a week, with the servings chosen (null: the recipe's own). */
export type PlanSnapshot = Record<string, number | null>;

export interface GroceryList {
  id: string;
  householdId: string;
  weekStart: string;
  mealPlanId: string | null;
  status: GroceryListStatus;
  completedAt: string | null;
  /** The planned recipes and servings it was last built from. */
  builtFrom: PlanSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroceryListItem {
  id: string;
  householdId: string;
  groceryListId: string;
  name: string;
  /** Its own amount. On an item someone added, recipes never change this:
   *  what they need on top is in recipeQuantity. Show formatItemAmount(). */
  quantity: number | null;
  unit: string | null;
  recipeQuantity: number | null;
  recipeUnit: string | null;
  /** Some recipe also needs an unmeasured amount: "1 tsp + some". */
  plusSome: boolean;
  category: IngredientCategory;
  store: StoreName;
  checked: boolean;
  dismissed: boolean;
  recipeIds: string[]; // which recipes need this item
  isManual: boolean;
  /** Which merged ingredient a recipe item stands for (MergedIngredient.matchKey).
   *  Null on items people added, and on recipe items from before migration 024. */
  matchKey: string | null;
  sortOrder: number;
}

export type StoreName = "trader-joes" | "whole-foods" | "hmart" | "target" | "costco" | "other";

/** Grocery list section. These are the exact values stored on pinned items
 *  and produced by the ingredient→section map — capitalized, as displayed. */
export type GroceryDisplayCategory = "Protein" | "Produce" | "Dairy" | "Pantry" | "Other";

export interface MergedIngredient {
  name: string; // name used for matching (see matchName)
  /** Name plus kind of unit: one row per key on a list. */
  matchKey: string;
  displayName: string; // human-readable name for UI
  quantity: number | null;
  unit: string | null;
  /** Some recipe also needs an unmeasured amount: "1 tsp + some". */
  plusSome: boolean;
  category: GroceryDisplayCategory;
  store: StoreName;
  recipeIds: string[]; // which recipes need this item
}

export interface PinnedGroceryItem {
  id: string;
  householdId: string;
  name: string;
  category: GroceryDisplayCategory;
  store: StoreName;
  quantity: number | null;
  unit: string | null;
  createdAt: string;
}

export interface PantryItem {
  id: string;
  householdId: string;
  name: string;
  createdAt: string;
}

// ── Household Types ──

export interface MealSchedule {
  breakfast: number;
  lunch: number;
  dinner: number;
  snacks: number;
}

export interface GroceryCategory {
  name: string;
  ingredientTypes: IngredientCategory[];
}

export interface NutritionPriority {
  nutrient: keyof NutritionInfo;
  rank: number;
}

export type HouseholdRole = "admin" | "member";

export type InviteStatus = "pending" | "accepted" | "expired";

export interface Household {
  id: string;
  name: string;
  inviteCode: string;
  inviteCodeExpiresAt: string | null;
  groceryStores: string[];
  defaultStore: string;
  mealSchedule: MealSchedule;
  defaultServings: number;
  /** How many people eat the planned meals */
  householdSize: number;
  dietaryPreferences: string[];
  groceryCategories: GroceryCategory[];
  nutritionPriorities: NutritionPriority[];
  createdAt: string;
  updatedAt: string;
}

export interface HouseholdMember {
  id: string;
  householdId: string;
  userId: string;
  role: HouseholdRole;
  displayName: string | null;
  createdAt: string;
}

export interface HouseholdInvite {
  id: string;
  householdId: string;
  email: string;
  invitedBy: string;
  status: InviteStatus;
  expiresAt: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  displayName: string | null;
  onboardingCompleted: boolean;
  onboardingSkipped: boolean;
  activeHouseholdId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Sharing ──

export interface RecipeShare {
  id: string;
  recipeId: string;
  token: string;
  viewCount: number;
  saveCount: number;
  revokedAt: string | null;
  createdAt: string;
}

/** What the public share page can see: the recipe's content and who shared
 *  it. Never household ids. */
export interface SharedRecipe {
  recipeId: string;
  sharedBy: string | null;
  recipe: Omit<Recipe, "id" | "householdId" | "nutritionStale" | "createdAt" | "updatedAt">;
}

// ── Recipe generation (Phase 8E) ──

export interface GenerationOption {
  title: string;
  summary: string;
}

/** Enough of a saved recipe to recognize it as a duplicate. */
export interface SavedRecipeRef {
  id: string;
  title: string;
  sourceName: string | null;
}

export interface LibraryMatch {
  recipeId: string;
  title: string;
  mealType: MealType;
  reason: string;
}

export type GenerationMessage =
  | {
      role: "user";
      content: string;
      /** Photos are not stored; keep how many there were and what Claude saw. */
      photoCount: number;
      seenIngredients: string[];
      at: string;
    }
  | {
      role: "assistant";
      reply: string;
      options: GenerationOption[] | null;
      recipe: ParsedRecipe | null;
      libraryMatches: LibraryMatch[];
      at: string;
    };

export type GenerationStatus = "active" | "saved";

export interface RecipeGeneration {
  id: string;
  householdId: string;
  createdBy: string;
  title: string;
  messages: GenerationMessage[];
  draft: ParsedRecipe | null;
  status: GenerationStatus;
  savedRecipeId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroceryListWithItems {
  list: GroceryList;
  items: GroceryListItem[];
}

export interface RecipeHistory {
  id: string;
  householdId: string;
  recipeId: string;
  cookedAt: string;
  rating: number | null; // 1-5
  notes: string | null;
}

// ── Dietary Types ──

export type DietaryFlag =
  | "vegetarian"
  | "vegan"
  | "gluten-free"
  | "dairy-free"
  | "nut-free"
  | "shellfish-free"
  | "low-sodium"
  | "low-cholesterol";

export const DIETARY_FLAG_LABELS: Record<DietaryFlag, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  "gluten-free": "Gluten-Free",
  "dairy-free": "Dairy-Free",
  "nut-free": "Nut-Free",
  "shellfish-free": "Shellfish-Free",
  "low-sodium": "Low Sodium",
  "low-cholesterol": "Low Cholesterol",
};

export interface DietaryWarning {
  preference: string;
  message: string;
}

// ── AI / Parser Types ──

export interface ParsedRecipe {
  title: string;
  description: string | null;
  cuisine: CuisineType;
  mealType: MealType;
  difficulty: DifficultyLevel;
  servings: number;
  totalTimeMinutes: number | null;
  ingredients: Ingredient[];
  instructions: string[];
  nutrition: NutritionInfo;
  dietaryFlags: DietaryFlag[];
  tags: string[];
  imageUrl: string | null;
  isSlowCooker: boolean;
  sourceName: string | null;
}

// ── Nutrition Thresholds ──

/** Per-serving thresholds for health flags */
export const NUTRITION_THRESHOLDS = {
  cholesterol: {
    warning: 60, // mg — flag as "moderate"
    danger: 100, // mg — flag as "high"
  },
  saturatedFat: {
    warning: 5, // g
    danger: 8, // g
  },
  sodium: {
    warning: 600, // mg
    danger: 900, // mg
  },
} as const;

/** Daily limits for an adult eating 2,000 kcal */
export const DAILY_LIMITS = {
  cholesterol: 300, // mg: the FDA Daily Value
  saturatedFat: 13, // g: the American Heart Association's ~6% of calories
  sodium: 2300, // mg: the FDA Daily Value and the Dietary Guidelines limit
} as const;

// ── UI Constants ──

export const CUISINE_LABELS: Record<CuisineType, string> = {
  american: "American",
  italian: "Italian",
  mexican: "Mexican",
  asian: "Asian",
  mediterranean: "Mediterranean",
  indian: "Indian",
  "middle-eastern": "Middle Eastern",
  french: "French",
  other: "Other",
};

/** Every store except Trader Joe's (the default), in display order.
 *  Shared by the grocery view and the clipboard export so the two can't
 *  drift (a missing store here silently drops its items). */
export const NON_TJ_STORES: StoreName[] = ["target", "whole-foods", "hmart", "costco", "other"];

export const STORE_LABELS: Record<StoreName, string> = {
  "trader-joes": "Trader Joe's",
  "whole-foods": "Whole Foods",
  hmart: "H Mart",
  target: "Target",
  costco: "Costco",
  other: "Other",
};

export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

export const NUTRITION_LABELS: Record<keyof NutritionInfo, string> = {
  calories: "Calories",
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
  saturatedFat: "Saturated Fat",
  cholesterol: "Cholesterol",
  fiber: "Fiber",
  sodium: "Sodium",
};

export const NUTRITION_UNITS: Record<keyof NutritionInfo, string> = {
  calories: "kcal",
  protein: "g",
  carbs: "g",
  fat: "g",
  saturatedFat: "g",
  cholesterol: "mg",
  fiber: "g",
  sodium: "mg",
};

export const CATEGORY_LABELS: Record<IngredientCategory, string> = {
  produce: "Produce",
  meat: "Meat & Poultry",
  seafood: "Seafood",
  dairy: "Dairy & Eggs",
  grain: "Grains & Bread",
  canned: "Canned & Jarred",
  spice: "Spices & Herbs",
  "oil-vinegar": "Oils & Vinegars",
  condiment: "Condiments & Sauces",
  frozen: "Frozen",
  other: "Other",
};

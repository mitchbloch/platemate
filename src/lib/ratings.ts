import type { RecipeSummary } from "./types";

/** Rating rules shared by the server and the browser. */

export const MAX_RATING = 5;
/** At this or below, you probably won't make it again */
export const LOW_RATING = 2;

/** Household average per recipe. A recipe nobody has rated has no entry. */
export type RatingAverages = Record<string, number>;

/** One recipe's ratings, from the signed-in person's point of view. */
export interface RecipeRatings {
  mine: number | null;
  others: { userId: string; name: string; rating: number }[];
}

export function isRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_RATING;
}

export function averageRatings(rows: { recipeId: string; rating: number }[]): RatingAverages {
  const byRecipe = new Map<string, number[]>();
  for (const { recipeId, rating } of rows) {
    byRecipe.set(recipeId, [...(byRecipe.get(recipeId) ?? []), rating]);
  }
  return Object.fromEntries(
    [...byRecipe].map(([id, ratings]) => [id, ratings.reduce((sum, r) => sum + r, 0) / ratings.length]),
  );
}

/** "4" or "4.5" */
export function formatRating(average: number): string {
  return String(Math.round(average * 10) / 10);
}

// ── Filter and sort ──

/** In menu order. */
export const RATING_FILTERS = [
  ["all", "Any rating"],
  ["4", "4+ stars"],
  ["3", "3+ stars"],
  ["none", "Not rated"],
] as const;
export type RatingFilter = (typeof RATING_FILTERS)[number][0];

export function parseRatingFilter(value: string | null): RatingFilter {
  return RATING_FILTERS.find(([key]) => key === value)?.[0] ?? "all";
}

export function matchesRatingFilter(average: number | undefined, filter: RatingFilter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return average === undefined;
  return average !== undefined && average >= Number(filter);
}

export const RECIPE_SORTS = [["newest", "Newest"], ["rating", "Highest rated"]] as const;
export type RecipeSort = (typeof RECIPE_SORTS)[number][0];

export function parseRecipeSort(value: string | null): RecipeSort {
  return value === "rating" ? "rating" : "newest";
}

/** Recipes arrive newest first; ties and unrated recipes keep that order. */
export function sortRecipes(recipes: RecipeSummary[], sort: RecipeSort, averages: RatingAverages): RecipeSummary[] {
  if (sort === "newest") return recipes;
  return [...recipes].sort((a, b) => (averages[b.id] ?? 0) - (averages[a.id] ?? 0));
}

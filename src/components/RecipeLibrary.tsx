"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { readUrlParam, useUrlMirror } from "@/hooks/useUrlMirror";
import type { RecipeSummary } from "@/lib/types";
import { matchesRecipeQuery } from "@/lib/recipeSearch";
import {
  matchesRatingFilter, parseRatingFilter, parseRecipeSort, RATING_FILTERS, RECIPE_SORTS, sortRecipes, type RatingAverages,
} from "@/lib/ratings";
import FilterSelect from "./FilterSelect";
import RecipeCard from "./RecipeCard";
import RecipeSearchInput from "./RecipeSearchInput";

/** The recipe grid with search, rating filter and sort. They live in the URL
 *  (`?q=&rating=&sort=`) so that going back from a recipe returns to the same
 *  view. */
export default function RecipeLibrary({ recipes, ratings }: { recipes: RecipeSummary[]; ratings: RatingAverages }) {
  // Only the initial value comes from the router; after mount the input owns
  // the query and the URL merely mirrors it.
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [ratingFilter, setRatingFilter] = useState(parseRatingFilter(searchParams.get("rating")));
  const [sort, setSort] = useState(parseRecipeSort(searchParams.get("sort")));

  // Mirror them into the URL (native history API: no server round-trip
  // on this dynamic page, no echo of stale text into the input)
  useUrlMirror({
    q: query,
    rating: ratingFilter === "all" ? "" : ratingFilter,
    sort: sort === "newest" ? "" : sort,
  });

  // Back/forward is the only time the URL should drive the controls.
  useEffect(() => {
    function onPopState() {
      setQuery(readUrlParam("q"));
      setRatingFilter(parseRatingFilter(readUrlParam("rating")));
      setSort(parseRecipeSort(readUrlParam("sort")));
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const visible = useMemo(() => {
    const matching = recipes.filter(
      (r) => matchesRatingFilter(ratings[r.id], ratingFilter) && matchesRecipeQuery(r, query),
    );
    return sortRecipes(matching, sort, ratings);
  }, [recipes, ratings, query, ratingFilter, sort]);

  function showAll() {
    setQuery("");
    setRatingFilter("all");
  }

  return (
    <div>
      <div className="mb-4 space-y-2">
        <RecipeSearchInput
          value={query}
          onChange={setQuery}
          resultCount={visible.length}
          totalCount={recipes.length}
          filtered={ratingFilter !== "all"}
        />
        <div className="flex flex-wrap gap-2">
          <FilterSelect label="Filter by rating" value={ratingFilter} options={RATING_FILTERS} onChange={setRatingFilter} />
          <FilterSelect label="Sort recipes" value={sort} options={RECIPE_SORTS} onChange={setSort} />
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <p className="mb-2 text-text-secondary">
            {query.trim() ? <>No recipes match &ldquo;{query}&rdquo;{ratingFilter !== "all" && " with that rating"}.</> : "No recipes match that rating."}
          </p>
          <button
            type="button"
            onClick={showAll}
            className="min-h-11 text-sm font-medium text-primary hover:text-primary-dark"
          >
            Show all recipes
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((recipe) => (
            <RecipeCard key={recipe.id} recipe={recipe} averageRating={ratings[recipe.id]} />
          ))}
        </div>
      )}
    </div>
  );
}

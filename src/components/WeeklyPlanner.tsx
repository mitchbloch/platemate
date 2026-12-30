"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useListPlan } from "@/hooks/useListPlan";
import { apiFetch } from "@/lib/apiFetch";
import { useUrlMirror } from "@/hooks/useUrlMirror";
import { isListOutdated, planSnapshot, type ListPlan } from "@/lib/listPlan";
import { formatWeekLabel, rememberWeek, shiftWeek } from "@/lib/weekDates";
import type { RecipeSummary, MealPlanRecipe, CuisineType, MealType } from "@/lib/types";
import { CUISINE_LABELS, MEAL_TYPE_LABELS } from "@/lib/types";
import { CUISINES, MEAL_TYPES } from "@/lib/recipeValidation";
import { suggestRecipes } from "@/lib/recommendations";
import { compareHeartHealthy } from "@/lib/nutritionChecks";
import { matchesRecipeQuery } from "@/lib/recipeSearch";
import { matchesRatingFilter, RATING_FILTERS, parseRatingFilter, type RatingAverages } from "@/lib/ratings";
import { ToastContainer, useToast } from "./Toast";
import AverageRating from "./AverageRating";
import FilterSelect from "./FilterSelect";
import RecipeSearchInput from "./RecipeSearchInput";
import ServingsStepper from "./ServingsStepper";
import NutritionBadge from "./NutritionBadge";
import WeeklyNutritionSummary from "./WeeklyNutritionSummary";

/** For saves: a slow connection gets longer than when loading. */
const SAVE_TIMEOUT_MS = 20_000;

type MealWithRecipe = MealPlanRecipe & { recipe: RecipeSummary };

interface WeeklyPlannerProps {
  initialRecipes: RecipeSummary[];
  initialMeals: MealWithRecipe[];
  initialListPlan: ListPlan;
  initialWeekStart: string;
  /** This week, as the server sees it. */
  currentWeekStart: string;
  lastCookedDates: Record<string, string>;
  ratings: RatingAverages;
  /** How many people eat the planned meals */
  householdSize: number;
}

type PickerSort = "suggested" | "heart";
const PICKER_SORTS: [PickerSort, string][] = [["suggested", "Suggested first"], ["heart", "Heart-healthy first"]];

const CUISINE_FILTERS = [["all", "All Cuisines"], ...Object.entries(CUISINE_LABELS)] as [CuisineType | "all", string][];
const MEAL_TYPE_FILTERS = [["all", "All Types"], ...Object.entries(MEAL_TYPE_LABELS)] as [MealType | "all", string][];

export default function WeeklyPlanner({
  initialRecipes,
  initialMeals,
  initialListPlan,
  initialWeekStart,
  currentWeekStart,
  lastCookedDates: initialLastCookedDates,
  ratings,
  householdSize,
}: WeeklyPlannerProps) {
  const [weekStart, setWeekStart] = useState(initialWeekStart);
  const [meals, setMeals] = useState<MealWithRecipe[]>(initialMeals);
  const [recipes] = useState<RecipeSummary[]>(initialRecipes);
  const [lastCookedDates, setLastCookedDates] = useState(initialLastCookedDates);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const { toasts, showToast } = useToast();

  // Picker state lives in the URL (?add=1&q=&cuisine=&type=&rating=&sort=) so that opening
  // a recipe from the picker and coming back lands you where you were.
  const searchParams = useSearchParams();
  const urlCuisine = searchParams.get("cuisine");
  const urlType = searchParams.get("type");
  const [showPicker, setShowPicker] = useState(searchParams.get("add") === "1");
  const [adding, setAdding] = useState<Set<string>>(new Set()); // recipeIds with adds in flight

  // Recipe picker filters
  const [filterCuisine, setFilterCuisine] = useState<CuisineType | "all">(
    CUISINES.includes(urlCuisine as CuisineType) ? (urlCuisine as CuisineType) : "all",
  );
  const [filterMealType, setFilterMealType] = useState<MealType | "all">(
    MEAL_TYPES.includes(urlType as MealType) ? (urlType as MealType) : "all",
  );
  const [filterRating, setFilterRating] = useState(parseRatingFilter(searchParams.get("rating")));
  const [sortBy, setSortBy] = useState<PickerSort>(searchParams.get("sort") === "heart" ? "heart" : "suggested");
  const [searchQuery, setSearchQuery] = useState(searchParams.get("q") ?? "");

  const pickerParams = {
    add: showPicker ? "1" : "",
    q: showPicker ? searchQuery : "",
    cuisine: showPicker && filterCuisine !== "all" ? filterCuisine : "",
    type: showPicker && filterMealType !== "all" ? filterMealType : "",
    rating: showPicker && filterRating !== "all" ? filterRating : "",
    sort: showPicker && sortBy !== "suggested" ? sortBy : "",
  };
  useUrlMirror(pickerParams);

  /** Link to a recipe that knows how to bring you back here, showing the
   *  amounts for the servings planned. */
  function recipeHref(recipeId: string, servings?: number | null): string {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(pickerParams)) if (v) qs.set(k, v);
    const from = qs.toString() ? `/plan?${qs}` : "/plan";
    return `/recipes/${recipeId}?from=${encodeURIComponent(from)}${servings ? `&servings=${servings}` : ""}`;
  }

  const { listPlan } = useListPlan(weekStart, initialListPlan);
  const listOutdated = listPlan !== null && !listPlan.completed && isListOutdated(listPlan.builtFrom, planSnapshot(meals));

  // Completion flow
  const [showCompletePrompt, setShowCompletePrompt] = useState(false);
  const [completeMeals, setCompleteMeals] = useState<MealWithRecipe[]>([]);
  const [checkedRecipeIds, setCheckedRecipeIds] = useState<Set<string>>(new Set());
  const [completing, setCompleting] = useState(false);

  const isCurrentWeek = weekStart === currentWeekStart;
  const isPastWeek = weekStart < currentWeekStart;

  // Group meals by type
  const mealGroups = [
    { type: "breakfast" as MealType, label: "Breakfasts", items: meals.filter((m) => m.mealType === "breakfast") },
    { type: "lunch" as MealType, label: "Lunches", items: meals.filter((m) => m.mealType === "lunch") },
    { type: "dinner" as MealType, label: "Dinners", items: meals.filter((m) => m.mealType === "dinner") },
    { type: "snacks" as MealType, label: "Snacks", items: meals.filter((m) => m.mealType === "snacks") },
  ];
  const currentPlanRecipeIds = useMemo(
    () => new Set(meals.map((m) => m.recipeId)),
    [meals],
  );
  const currentPlanCuisines = useMemo(
    () => meals.map((m) => m.recipe.cuisine),
    [meals],
  );

  // Suggestions
  const suggestions = useMemo(
    () => suggestRecipes(recipes, lastCookedDates, currentPlanRecipeIds, currentPlanCuisines),
    [recipes, lastCookedDates, currentPlanRecipeIds, currentPlanCuisines],
  );

  // Filtered recipes for picker
  const filteredRecipes = useMemo(() => {
    const matching = suggestions.filter((s) => {
      if (filterCuisine !== "all" && s.recipe.cuisine !== filterCuisine) return false;
      if (filterMealType !== "all" && s.recipe.mealType !== filterMealType) return false;
      if (!matchesRatingFilter(ratings[s.recipe.id], filterRating)) return false;
      return matchesRecipeQuery(s.recipe, searchQuery);
    });
    // Ties keep the suggested order
    return sortBy === "heart" ? matching.sort((a, b) => compareHeartHealthy(a.recipe, b.recipe)) : matching;
  }, [suggestions, filterCuisine, filterMealType, filterRating, ratings, searchQuery, sortBy]);
  const isFiltering = filterCuisine !== "all" || filterMealType !== "all" || filterRating !== "all" || searchQuery.trim() !== "";

  const plannedNutrition = meals.map((m) => ({
    nutrition: m.recipe.nutrition,
    servings: m.servingsOverride ?? m.recipe.servings,
  }));

  // Top suggestions for the banner
  const topSuggestions = suggestions.slice(0, 3);

  // ── Data Fetching ──

  // Monotonic token so a slow response for an old week can never overwrite
  // state after the user has navigated again.
  const fetchSeq = useRef(0);

  /** The week on screen, for work that finishes later. */
  const weekRef = useRef(initialWeekStart);

  const fetchWeekData = useCallback(async (week: string) => {
    const token = ++fetchSeq.current;
    weekRef.current = week;
    setLoading(true);
    setLoadFailed(false);
    const { data } = await apiFetch<{ meals: MealWithRecipe[] }>(`/api/meal-plans?week=${week}`);
    if (token !== fetchSeq.current) return; // stale — a newer navigation won
    setLoading(false);
    setMeals(data?.meals ?? []);
    setLoadFailed(!data);
    if (data) rememberWeek(week);
  }, []);

  /** Apply the result of a change, made when `fetchSeq` was `seen`, to the
   *  view it was made in. Another week is left alone; the same week opened
   *  again may have loaded from before the change, so it loads once more. */
  function settle(week: string, seen: number, apply: () => void) {
    if (seen === fetchSeq.current) apply();
    else if (week === weekRef.current) void fetchWeekData(week);
  }

  const checkPreviousWeek = useCallback(async (prevWeek: string) => {
    try {
      const res = await fetch(`/api/meal-plans?week=${prevWeek}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.plan && data.meals.length > 0) {
        // Ask only about meals not recorded as cooked that week
        const cookedRes = await fetch(`/api/recipe-history?week=${prevWeek}`);
        if (cookedRes.ok) {
          const cooked: string[] = await cookedRes.json();
          const unrecorded = data.meals.filter((m: MealWithRecipe) => !cooked.includes(m.recipeId));
          if (unrecorded.length > 0 && weekRef.current === shiftWeek(prevWeek, 1)) {
            setCompleteMeals(unrecorded);
            setCheckedRecipeIds(new Set(unrecorded.map((m: MealWithRecipe) => m.recipeId)));
            setShowCompletePrompt(true);
          }
        }
      }
    } catch {
      // Silently fail — completion prompt is not critical
    }
  }, []);

  // ── Navigation ──

  async function navigateWeek(direction: number) {
    const newWeek = shiftWeek(weekStart, direction);
    setWeekStart(newWeek);
    setShowPicker(false);
    setShowCompletePrompt(false);
    await fetchWeekData(newWeek);

    // Check if previous week needs completion (only when navigating forward)
    if (direction > 0) {
      await checkPreviousWeek(weekStart);
    }
  }

  async function goToCurrentWeek() {
    setWeekStart(currentWeekStart);
    setShowPicker(false);
    setShowCompletePrompt(false);
    await fetchWeekData(currentWeekStart);
  }

  // ── Add/Remove Meals ──

  async function addMeal(recipe: RecipeSummary) {
    if (adding.has(recipe.id)) return; // request already in flight
    const seen = fetchSeq.current;
    setAdding((prev) => new Set(prev).add(recipe.id));
    // Shown at once; saving gives it its real ID
    const meal: MealWithRecipe = {
      id: `adding-${recipe.id}`,
      householdId: "",
      mealPlanId: "",
      recipeId: recipe.id,
      dayOfWeek: 0,
      mealType: recipe.mealType,
      servingsOverride: null,
      recipe,
    };
    setMeals((prev) => [...prev, meal]);

    const { data, error } = await apiFetch<Pick<MealPlanRecipe, "id" | "mealType" | "servingsOverride"> & { planId: string }>(
      "/api/meal-plans/recipes",
      { method: "POST", body: { weekStart, recipeId: recipe.id, mealType: recipe.mealType }, timeoutMs: SAVE_TIMEOUT_MS },
    );
    setAdding((prev) => {
      const next = new Set(prev);
      next.delete(recipe.id);
      return next;
    });
    settle(weekStart, seen, () =>
      setMeals((prev) =>
        prev.flatMap((m) => {
          if (m.id !== meal.id) return [m];
          // Someone may have planned it already: then this is that meal
          return data ? [{ ...meal, id: data.id, mealPlanId: data.planId, mealType: data.mealType, servingsOverride: data.servingsOverride }] : [];
        }),
      ),
    );
    if (!data) showToast(`Couldn't add "${recipe.title}". ${error}.`);
  }

  async function removeMeal(meal: MealWithRecipe) {
    const seen = fetchSeq.current;
    const index = meals.findIndex((m) => m.id === meal.id);
    setMeals((prev) => prev.filter((m) => m.id !== meal.id));

    const { ok } = await apiFetch(`/api/meal-plans/${meal.mealPlanId}/recipes/${meal.id}`, {
      method: "DELETE",
      timeoutMs: SAVE_TIMEOUT_MS,
    });
    settle(weekStart, seen, () => {
      // Back where it was
      if (!ok) setMeals((prev) => [...prev.slice(0, index), meal, ...prev.slice(index)]);
    });
    if (!ok) showToast(`Couldn't remove "${meal.recipe.title}". Try again.`);
  }

  // ── Servings ──

  // One save at a time per meal: taps made meanwhile are combined and sent
  // next, so a slow early request can't overwrite a later one.
  const servingsSaves = useRef(new Map<string, { saved: number | null; wanted: number | null }>());

  async function changeServings(meal: MealWithRecipe, servings: number) {
    // Null follows the recipe, also when its servings are corrected later
    const wanted = servings === meal.recipe.servings ? null : servings;
    const show = (servingsOverride: number | null) =>
      setMeals((prev) => prev.map((m) => (m.id === meal.id ? { ...m, servingsOverride } : m)));
    show(wanted);

    const running = servingsSaves.current.get(meal.id);
    if (running) {
      running.wanted = wanted;
      return;
    }
    const save = { saved: meal.servingsOverride, wanted };
    const seen = fetchSeq.current;
    servingsSaves.current.set(meal.id, save);
    let failure: string | null = null;
    while (save.saved !== save.wanted && !failure) {
      const sending = save.wanted;
      const { ok, error } = await apiFetch(`/api/meal-plans/${meal.mealPlanId}/recipes/${meal.id}`, {
        method: "PATCH",
        body: { servings: sending },
        timeoutMs: SAVE_TIMEOUT_MS,
      });
      if (ok) save.saved = sending;
      else failure = error ?? "Couldn't change the servings";
    }
    servingsSaves.current.delete(meal.id);
    settle(weekStart, seen, () => {
      if (failure) show(save.saved);
    });
    if (failure) showToast(failure);
  }

  // ── Complete Week ──

  async function completeWeek() {
    if (!completeMeals.length) return;
    setCompleting(true);

    // Find the plan ID from the complete meals
    const planId = completeMeals[0].mealPlanId;

    try {
      const res = await fetch(`/api/meal-plans/${planId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipeIds: Array.from(checkedRecipeIds),
        }),
      });
      if (!res.ok) throw new Error("Failed to complete");
      const data = await res.json();

      // Refresh last cooked dates
      const historyRes = await fetch("/api/recipe-history");
      if (historyRes.ok) {
        setLastCookedDates(await historyRes.json());
      }

      setShowCompletePrompt(false);
      setCompleteMeals([]);
      showToast(`Logged ${data.logged} recipe${data.logged === 1 ? "" : "s"} to history`, "success");
    } catch {
      showToast("Failed to log history");
    } finally {
      setCompleting(false);
    }
  }

  function toggleChecked(recipeId: string) {
    setCheckedRecipeIds((prev) => {
      const next = new Set(prev);
      if (next.has(recipeId)) next.delete(recipeId);
      else next.add(recipeId);
      return next;
    });
  }

  // ── Render ──

  const groceryLink = (label: string) => (
    <Link
      href="/grocery"
      // Opens on the week shown here, also after the pick has expired
      onClick={() => weekStart !== initialWeekStart && rememberWeek(weekStart)}
      className="inline-flex min-h-11 items-center font-medium text-primary hover:text-primary-dark"
    >
      {label} &rarr;
    </Link>
  );

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} />
      {/* Week Header */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => navigateWeek(-1)}
          className="min-h-11 rounded-lg border border-border px-3 text-sm text-text-secondary transition-colors hover:bg-border-light hover:text-text"
        >
          &larr; Prev
        </button>
        <div className="text-center">
          <h1 className="font-display text-xl font-semibold tracking-tight text-text">
            {formatWeekLabel(weekStart)}
          </h1>
          {!isCurrentWeek && (
            <button
              onClick={goToCurrentWeek}
              className="mt-1 text-xs text-primary hover:text-primary-dark transition-colors"
            >
              Go to this week
            </button>
          )}
        </div>
        <button
          onClick={() => navigateWeek(1)}
          className="min-h-11 rounded-lg border border-border px-3 text-sm text-text-secondary transition-colors hover:bg-border-light hover:text-text"
        >
          Next &rarr;
        </button>
      </div>

      {loading && (
        <div className="py-8 text-center text-text-muted">
          <div className="spinner mx-auto mb-3 h-6 w-6" />
          Loading...
        </div>
      )}

      {/* Incomplete Week Banner */}
      {showCompletePrompt && completeMeals.length > 0 && (
        <div className="rounded-2xl border border-gold-light bg-gold-light/50 p-4">
          <h3 className="mb-2 text-sm font-medium text-gold">
            Log last week&apos;s meals?
          </h3>
          <p className="mb-3 text-xs text-text-muted">
            Uncheck any meals you didn&apos;t actually cook.
          </p>
          <div className="mb-3 space-y-2">
            {completeMeals.map((meal) => (
              <label key={meal.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={checkedRecipeIds.has(meal.recipeId)}
                  onChange={() => toggleChecked(meal.recipeId)}
                  className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                />
                <span className="text-sm text-text-secondary">{meal.recipe.title}</span>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              onClick={completeWeek}
              disabled={completing || checkedRecipeIds.size === 0}
              className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark disabled:opacity-50"
            >
              {completing ? "Logging..." : `Log ${checkedRecipeIds.size} meal${checkedRecipeIds.size === 1 ? "" : "s"}`}
            </button>
            <button
              onClick={() => setShowCompletePrompt(false)}
              className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-secondary transition-colors hover:bg-border-light"
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {!loading && loadFailed && (
        <div role="alert" className="rounded-2xl border border-danger-light bg-danger-light/50 px-4 py-8 text-center">
          <p className="text-text">Couldn&apos;t load this week.</p>
          <p className="mt-1 text-sm text-text-secondary">Check your connection. Your plan is still saved.</p>
          <button
            onClick={() => fetchWeekData(weekStart)}
            className="mt-4 min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-white shadow-warm transition-colors hover:bg-primary-dark"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !loadFailed && (
        <>
          {listOutdated ? (
            <div role="status" className="rounded-2xl border border-gold-light bg-gold-light/50 p-4 text-sm text-text">
              <p>Your plan changed since the grocery list was made. Updating keeps your ticks, stores and own items.</p>
              {groceryLink("Update grocery list")}
            </div>
          ) : (
            meals.length > 0 && <div className="flex justify-end text-sm">{groceryLink("Grocery list")}</div>
          )}

          {/* Planned Meals */}
          {meals.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-border py-12 text-center">
              <p className="mb-2 text-text-muted">No meals planned yet</p>
              <button
                onClick={() => setShowPicker(true)}
                className="text-sm font-medium text-primary hover:text-primary-dark transition-colors"
              >
                Pick some meals for the week
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {mealGroups.map((group) =>
                group.items.length > 0 ? (
                  <div key={group.type}>
                    <h2 className="mb-2 text-sm font-medium text-text-muted">
                      {group.label} ({group.items.length})
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {group.items.map((meal) => (
                        <MealCard
                          key={meal.id}
                          meal={meal}
                          saving={!meal.mealPlanId}
                          href={recipeHref(meal.recipeId, meal.servingsOverride)}
                          onRemove={() => removeMeal(meal)}
                          onServings={(servings) => changeServings(meal, servings)}
                        />
                      ))}
                    </div>
                  </div>
                ) : null,
              )}
            </div>
          )}

          {/* Add Meals Button */}
          {meals.length > 0 && !showPicker && (
            <button
              onClick={() => setShowPicker(true)}
              className="w-full rounded-2xl border-2 border-dashed border-border py-3 text-sm font-medium text-text-muted transition-colors hover:border-primary hover:text-primary"
            >
              + Add more meals
            </button>
          )}

          {/* Totals stay in view while choosing */}
          {showPicker && (
            <div className="sticky top-0 z-10">
              <WeeklyNutritionSummary meals={plannedNutrition} householdSize={householdSize} condensed />
            </div>
          )}

          {/* Recipe Picker */}
          {showPicker && (
            <div className="rounded-2xl border border-border bg-surface p-4 shadow-warm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-text">
                  Add Meals
                </h2>
                <button
                  onClick={() => setShowPicker(false)}
                  className="min-h-11 px-2 text-sm text-text-muted hover:text-text-secondary transition-colors"
                >
                  Close
                </button>
              </div>

              {/* Search */}
              <div className="mb-3">
                <RecipeSearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  resultCount={filteredRecipes.length}
                  totalCount={recipes.length}
                  filtered={isFiltering}
                />
              </div>

              {/* Filters */}
              <div className="mb-4 flex flex-wrap gap-2">
                <FilterSelect label="Filter by cuisine" value={filterCuisine} options={CUISINE_FILTERS} onChange={setFilterCuisine} />
                <FilterSelect label="Filter by meal type" value={filterMealType} options={MEAL_TYPE_FILTERS} onChange={setFilterMealType} />
                <FilterSelect label="Filter by rating" value={filterRating} options={RATING_FILTERS} onChange={setFilterRating} />
                <FilterSelect label="Sort recipes" value={sortBy} options={PICKER_SORTS} onChange={setSortBy} />
              </div>

              {/* Suggestions Banner */}
              {topSuggestions.length > 0 && !isFiltering && sortBy === "suggested" && (
                <div className="mb-4 rounded-xl bg-accent-light/50 p-3">
                  <h3 className="mb-1.5 text-xs font-medium text-accent">
                    Suggestions
                  </h3>
                  <div className="space-y-1">
                    {topSuggestions.map((s) => (
                      <div
                        key={s.recipe.id}
                        className="flex items-center justify-between text-sm"
                      >
                        <div className="text-text-secondary">
                          <Link href={recipeHref(s.recipe.id)} className="font-medium text-text hover:text-primary">{s.recipe.title}</Link>
                          {" "}
                          <span className="text-xs text-text-muted">
                            &mdash; {s.reason}
                          </span>
                          <NutritionBadge recipe={s.recipe} compact />
                        </div>
                        {!currentPlanRecipeIds.has(s.recipe.id) && (
                          <button
                            onClick={() => addMeal(s.recipe)}
                            disabled={adding.has(s.recipe.id)}
                            className="ml-2 min-h-9 shrink-0 rounded-md bg-primary px-3 text-xs font-medium text-white transition-colors hover:bg-primary-dark disabled:opacity-50"
                          >
                            {adding.has(s.recipe.id) ? "..." : "Add"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recipe Grid */}
              {filteredRecipes.length === 0 ? (
                <p className="py-4 text-center text-sm text-text-muted">
                  {searchQuery.trim() ? `No recipes match “${searchQuery.trim()}”.` : "No recipes match your filters."}
                  {recipes.length === 0 && (
                    <>
                      {" "}
                      <Link href="/recipes/add" className="text-primary hover:text-primary-dark">
                        Import some recipes first.
                      </Link>
                    </>
                  )}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {filteredRecipes.map((suggestion) => {
                    const r = suggestion.recipe;
                    const isPlanned = currentPlanRecipeIds.has(r.id);
                    return (
                      <div
                        key={r.id}
                        className={`flex items-center justify-between rounded-xl border p-3 transition-colors ${
                          isPlanned
                            ? "border-border-light bg-border-light/50 opacity-50"
                            : "border-border bg-surface hover:border-primary/30"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            href={recipeHref(r.id)}
                            className="group flex min-h-9 items-center gap-1 text-sm font-medium text-text hover:text-primary"
                            title={r.title}
                          >
                            <span className="truncate">{r.title}</span>
                            <span aria-hidden="true" className="shrink-0 text-text-muted group-hover:text-primary">&rsaquo;</span>
                          </Link>
                          <div className="flex flex-wrap gap-1 mt-0.5 text-xs">
                            <AverageRating average={ratings[r.id]} />
                            <span className="text-xs text-text-muted">
                              {CUISINE_LABELS[r.cuisine]}
                            </span>
                            {r.isSlowCooker && (
                              <span className="text-xs text-gold">
                                Slow Cooker
                              </span>
                            )}
                            {r.totalTimeMinutes && (
                              <span className="text-xs text-text-muted">
                                {r.totalTimeMinutes}min
                              </span>
                            )}
                          </div>
                          <div className="mt-1">
                            <NutritionBadge recipe={r} compact />
                          </div>
                          {suggestion.reason && (
                            <div className="mt-0.5 text-xs text-text-muted">
                              {suggestion.reason}
                            </div>
                          )}
                        </div>
                        {isPlanned ? (
                          <span className="ml-2 shrink-0 text-xs text-text-muted">
                            Added
                          </span>
                        ) : (
                          <button
                            onClick={() => addMeal(r)}
                            disabled={adding.has(r.id)}
                            className="ml-2 min-h-11 shrink-0 rounded-lg bg-primary px-4 text-xs font-medium text-white shadow-warm transition-colors hover:bg-primary-dark disabled:opacity-50"
                          >
                            {adding.has(r.id) ? "..." : "Add"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Weekly Nutrition Summary */}
          {!showPicker && <WeeklyNutritionSummary meals={plannedNutrition} householdSize={householdSize} />}

          {/* Mark Complete Button (for past/current weeks with meals) */}
          {isPastWeek && meals.length > 0 && !showCompletePrompt && (
            <button
              onClick={() => {
                setCompleteMeals(meals);
                setCheckedRecipeIds(new Set(meals.map((m) => m.recipeId)));
                setShowCompletePrompt(true);
              }}
              className="w-full rounded-lg border border-border py-2 text-sm text-text-secondary transition-colors hover:bg-border-light"
            >
              Log this week&apos;s meals to history
            </button>
          )}
        </>
      )}
    </div>
  );
}

// ── Sub-components ──

function MealCard({
  meal,
  saving,
  href,
  onRemove,
  onServings,
}: {
  meal: MealWithRecipe;
  /** Not in the plan yet, so nothing on it can be changed */
  saving: boolean;
  href: string;
  onRemove: () => void;
  onServings: (servings: number) => void;
}) {
  const r = meal.recipe;
  return (
    <div inert={saving} className={`card-hover relative rounded-2xl border border-border bg-surface p-4 shadow-warm ${saving ? "opacity-60" : ""}`}>
      <button
        onClick={onRemove}
        className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-2xl text-lg text-text-muted transition-colors hover:bg-border-light hover:text-danger focus:outline-none focus:ring-2 focus:ring-danger"
        title="Remove from this week"
        aria-label="Remove from this week"
      >
        &times;
      </button>
      <Link href={href}>
        <h3 className="mb-1 pr-6 font-medium text-text hover:text-primary transition-colors">
          {r.title}
        </h3>
      </Link>
      <div className="flex flex-wrap gap-1.5 text-xs text-text-muted">
        <span className="rounded-md bg-accent-light px-1.5 py-0.5 text-accent">
          {CUISINE_LABELS[r.cuisine]}
        </span>
        {r.isSlowCooker && (
          <span className="rounded-md bg-gold-light px-1.5 py-0.5 text-gold">
            Slow Cooker
          </span>
        )}
        {r.totalTimeMinutes && <span>{r.totalTimeMinutes} min</span>}
      </div>
      <div className="mt-2">
        <NutritionBadge recipe={r} compact />
      </div>
      <div className="mt-2">
        <ServingsStepper title={r.title} servings={meal.servingsOverride ?? r.servings} recipeServings={r.servings} onChange={onServings} />
      </div>
    </div>
  );
}

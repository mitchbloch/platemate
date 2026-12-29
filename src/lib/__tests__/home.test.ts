import { beforeEach, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { fakePostgrest, type Row } from "@/test/fakePostgrest";

const current = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import("@/test/fakePostgrest").fakePostgrest> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createClient("http://db.test", "key", { global: { fetch: (...args) => current.db.fetch(...args) } }),
}));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1", getUser: async () => ({ id: "u1" }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

import { getHome } from "../home";

const [THIS, NEXT] = ["2026-12-27", "2027-01-03"];
const planned = (recipeId: string, week: string, mealType = "dinner"): Row => ({
  id: `m-${recipeId}-${week}`, household_id: "h1", meal_plan_id: `p-${week}`, recipe_id: recipeId, day_of_week: 0, meal_type: mealType, servings_override: null,
  meal_plans: { week_start: week }, recipes: { id: recipeId }, recipe: { id: recipeId, title: recipeId, servings: 2, ingredients: [], instructions: [] },
});
const item = (name: string, over: Row = {}): Row => ({
  id: name, household_id: "h1", grocery_list_id: "l1", name, checked: false, dismissed: false, recipe_ids: [], sort_order: 1, grocery_lists: { week_start: THIS }, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-30T17:00:00Z"), toFake: ["Date"] });
  current.db = fakePostgrest({
    recipes: [{ id: "r1", household_id: "h1" }],
    meal_plans: [THIS, NEXT].map((week) => ({ id: `p-${week}`, household_id: "h1", week_start: week })),
    meal_plan_recipes: [], grocery_lists: [], grocery_list_items: [],
  });
  return () => vi.useRealTimers();
});

it("is empty for a new household, and creates nothing", async () => {
  current.db.tables.recipes = [{ id: "x", household_id: "h2" }];
  expect(await getHome()).toEqual({
    hasRecipes: false, weekStart: THIS, defaultWeek: THIS, meals: [], nextWeekMeals: 0,
    shopping: { checked: 0, total: 0, completed: false, list: "current" },
  });
  expect(current.db.writes).toEqual([]);
});

it("shows the calendar week, also when the other pages open on the next", async () => {
  Object.assign(current.db.tables, {
    meal_plan_recipes: [planned("snack", THIS, "snacks"), planned("soup", THIS, "lunch"), planned("tacos", NEXT)],
    grocery_lists: [{ id: "l1", household_id: "h1", week_start: THIS, status: "completed", built_from: { snack: null, soup: null } }],
    grocery_list_items: [item("a", { checked: true }), item("b"), item("c", { dismissed: true }), item("d", { grocery_lists: { week_start: NEXT } })],
  });
  const home = await getHome();
  expect(home).toMatchObject({ hasRecipes: true, weekStart: THIS, defaultWeek: NEXT, nextWeekMeals: 1, shopping: { checked: 1, total: 2, completed: true } });
  expect(home.meals.map((m) => m.recipeId)).toEqual(["soup", "snack"]);
});

it("knows whether the list has the planned meals", async () => {
  current.db.tables.meal_plan_recipes = [planned("soup", THIS)];
  const state = async () => (await getHome()).shopping.list;
  expect(await state()).toBe("missing");
  const list: Row = { id: "l1", household_id: "h1", week_start: THIS, status: "edit", built_from: {} };
  current.db.tables.grocery_lists = [list];
  expect(await state()).toBe("missing");
  list.built_from = { soup: 4 };
  expect(await state()).toBe("outdated");
  list.built_from = { soup: null };
  expect(await state()).toBe("current");
});

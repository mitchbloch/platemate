// Updating a grocery list, from the route down to the database requests
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { formatItemAmount } from "@/lib/groceryAmount";
import { rowToGroceryListItem } from "@/lib/groceryRows";
import { fakePostgrest, type Row } from "@/test/fakePostgrest";

const current = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import("@/test/fakePostgrest").fakePostgrest> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createClient("http://db.test", "key", { global: { fetch: (...args) => current.db.fetch(...args) } }),
}));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1", getUser: async () => ({ id: "u1" }) }));

import { POST as updateList } from "../grocery-lists/route";
import { GET as getListPlan } from "../grocery-lists/plan/route";
import { POST as planRecipe } from "../meal-plans/recipes/route";

const WEEK = "2026-12-27";
const ingredient = (name: string, quantity: number | null = null, unit: string | null = null, category = "produce") =>
  ({ name, quantity, unit, preparation: null, category, raw: name });
type Ingredients = ReturnType<typeof ingredient>[];

function plan(recipes: Record<string, Ingredients | { servings: number; ingredients: Ingredients }>) {
  current.db.tables.meal_plan_recipes = Object.entries(recipes).map(([id, value]) => {
    const { servings, ingredients } = Array.isArray(value) ? { servings: null, ingredients: value } : value;
    return {
      id: `m-${id}`, household_id: "h1", meal_plan_id: "p1", recipe_id: id, day_of_week: 0, meal_type: "dinner", servings_override: servings,
      meal_plans: { week_start: WEEK }, recipes: { id }, recipe: { id, title: id, servings: 2, ingredients, instructions: [] },
    };
  });
}
const row = (id: string, name: string, over: Row = {}): Row => ({
  id, household_id: "h1", grocery_list_id: "l1", name, quantity: null, unit: null, recipe_quantity: null, recipe_unit: null, plus_some: false,
  category: "produce", store: "trader-joes", checked: false, dismissed: false, recipe_ids: [], is_manual: true, match_key: null, sort_order: 1000, ...over,
});
const setItems = (...rows: Row[]) => (current.db.tables.grocery_list_items = rows);

const post = () => updateList(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ weekStart: WEEK }) }));
async function update() {
  const res = await post();
  expect(res.status).toBe(200);
  return res.json();
}
const stored = () => current.db.tables.grocery_list_items;
const named = (name: string) => stored().filter((r) => r.name === name);
/** The list as people see it: "Eggs x15" */
const shown = () => stored().map((r) => `${r.name} ${formatItemAmount(rowToGroceryListItem(r))}`.trim()).sort();
const listPlan = async () => (await getListPlan(new NextRequest(`http://x/api?week=${WEEK}`))).json();

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  current.db = fakePostgrest(
    {
      meal_plans: [{ id: "p1", household_id: "h1", week_start: WEEK, notes: null, created_at: "", updated_at: "" }],
      meal_plan_recipes: [],
      grocery_lists: [{ id: "l1", household_id: "h1", week_start: WEEK, meal_plan_id: null, status: "edit", completed_at: null, built_from: null }],
      grocery_list_items: [],
      pantry_items: [],
      pinned_grocery_items: [],
      recipes: [],
    },
    { grocery_list_items: ["grocery_list_id", "match_key"], meal_plan_recipes: ["meal_plan_id", "recipe_id"] },
  );
});

const eggs = (n: number) => ingredient("eggs", n, null, "dairy");

describe("updating a list that is already up to date", () => {
  it("changes no items", async () => {
    setItems(row("s1", "Eggs", { quantity: 12 }));
    plan({ omelette: [eggs(3), ingredient("spinach", 200, "g")], soup: [ingredient("salt"), ingredient("salt", 1, "tsp")] });
    await update();
    const before = structuredClone(stored());
    current.db.writes.length = 0;
    await update();
    expect(stored()).toEqual(before);
    expect(current.db.writes).toEqual(["PATCH grocery_lists"]);
  });
});

describe("recipe items", () => {
  const recipes = { omelette: [ingredient("spinach", 200, "g")], soup: [ingredient("onion", 1)] };

  it("keep their tick, store, name, section, place and dismissal; amounts follow the plan", async () => {
    plan(recipes);
    await update();
    const [onion, spinach] = [named("Onion")[0], named("Spinach")[0]];
    Object.assign(onion, { checked: true, store: "target", sort_order: 7000, name: "Big onion", category: "other", quantity: 9 });
    Object.assign(spinach, { dismissed: true });

    plan({ ...recipes, stew: [ingredient("onion", 2), ingredient("carrot", 3)] });
    await update();
    expect(stored().find((r) => r.id === onion.id)).toMatchObject({
      checked: true, store: "target", sort_order: 7000, name: "Big onion", category: "other", quantity: 3, recipe_ids: ["soup", "stew"],
    });
    expect(stored().find((r) => r.id === spinach.id)).toMatchObject({ dismissed: true });
    expect(named("Carrot")).toHaveLength(1);
    expect(stored()).toHaveLength(3);
  });

  it("go when no recipe needs them, also when the whole plan is emptied", async () => {
    setItems(row("mine", "Paper towels"));
    plan(recipes);
    await update();
    plan({ soup: recipes.soup });
    await update();
    expect(shown()).toEqual(["Onion x1", "Paper towels"]);
    plan({});
    await update();
    expect(shown()).toEqual(["Paper towels"]);
  });

  it("stay the same row when measured another way", async () => {
    plan({ soup: [ingredient("salt", null, null, "spice")] });
    await update();
    const salt = named("Salt")[0];
    salt.checked = true;
    plan({ soup: [ingredient("salt", null, null, "spice")], bread: [ingredient("salt", 1, "tsp", "spice")] });
    await update();
    expect(shown()).toEqual(["Salt 1 tsp + some"]);
    expect(stored()[0]).toMatchObject({ id: salt.id, checked: true });
  });

  it("follow changed servings", async () => {
    plan(recipes);
    await update();
    plan({ ...recipes, omelette: { servings: 4, ingredients: recipes.omelette } });
    await update();
    expect(shown()).toEqual(["Onion x1", "Spinach 400 g"]);
  });

  it("from before this version are recognised, not duplicated", async () => {
    setItems(
      row("old1", "Onion", { is_manual: false, quantity: 1, checked: true, recipe_ids: ["soup"] }),
      row("old2", "Spinach", { is_manual: false, quantity: 200, unit: "g", store: "target", recipe_ids: ["omelette"] }),
      row("old3", "Leek", { is_manual: false, quantity: 1, recipe_ids: ["gone"] }),
    );
    plan(recipes);
    await update();
    expect(stored().map((r) => [r.id, r.match_key, r.checked, r.store])).toEqual([
      ["old1", "onion|", true, "trader-joes"], ["old2", "spinach|weight", false, "target"],
    ]);
  });
});

describe("staples and items people added", () => {
  it("keep their own amount however often the list is updated", async () => {
    setItems(row("s1", "Eggs", { quantity: 12 }));
    plan({ omelette: [eggs(3)] });
    for (let i = 0; i < 3; i++) {
      await update();
      expect(shown()).toEqual(["Eggs x15"]);
    }
    plan({});
    await update();
    expect(shown()).toEqual(["Eggs x12"]);
    expect(stored()[0]).toMatchObject({ quantity: 12, recipe_quantity: null, recipe_ids: [] });
  });

  it("stay ticked, and skipped this week", async () => {
    setItems(row("s1", "Eggs", { quantity: 12, dismissed: true }), row("s2", "Milk", { checked: true }));
    plan({ pancakes: [eggs(3), ingredient("milk", 2, "cup", "dairy")] });
    await update();
    expect(stored()).toMatchObject([{ id: "s1", dismissed: true }, { id: "s2", checked: true }]);
    expect(shown()).toEqual(["Eggs x15", "Milk 2 cup"]);
  });

  it("get a separate recipe row when the units can't be added", async () => {
    setItems(row("s1", "Spinach", { quantity: 1, unit: "bag" }));
    plan({ omelette: [ingredient("spinach", 200, "g")] });
    await update();
    await update();
    expect(shown()).toEqual(["Spinach 1 bag", "Spinach 200 g"]);
  });

  it("are put back to the staple's amount once, where the old version had added to it", async () => {
    current.db.tables.pinned_grocery_items = [
      { id: "p1", household_id: "h1", name: "Eggs", category: "Dairy", store: "trader-joes", quantity: 12, unit: null, created_at: "" },
    ];
    setItems(row("s1", "Eggs", { quantity: 18, recipe_ids: ["omelette"] }), row("s2", "Milk", { quantity: 2 }));
    plan({ omelette: [eggs(3)] });
    await update();
    expect(shown()).toEqual(["Eggs x15", "Milk x2"]);
    stored()[0].quantity = 24; // now an edit of this week's amount, to be kept
    await update();
    expect(shown()).toEqual(["Eggs x27", "Milk x2"]);
  });
});

describe("pantry items", () => {
  beforeEach(() => {
    current.db.tables.pantry_items = [{ id: "x", household_id: "h1", name: "whole milk", created_at: "" }];
    plan({ custard: [{ ...ingredient("whole milk", 2, "cup", "dairy"), shoppingName: "whole milk" } as never] });
  });

  it("are left out when they first appear, and stay once put back", async () => {
    const first = await update();
    expect(first.pantryDismissedNames).toEqual(["Whole milk"]);
    expect(stored()[0].dismissed).toBe(true);
    stored()[0].dismissed = false;
    const second = await update();
    expect(second.pantryDismissedNames).toEqual([]);
    expect(stored()[0].dismissed).toBe(false);
  });
});

describe("two phones and bad luck", () => {
  it("two updates at the same moment leave one row per item", async () => {
    setItems(row("s1", "Eggs", { quantity: 12 }));
    plan({ omelette: [eggs(3), ingredient("spinach", 200, "g")], soup: [ingredient("onion", 1)] });
    // Hold both until each has read the list and is about to write
    let waiting = 0;
    let release: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    current.db.hooks.before = async (method, table) => {
      if (method !== "POST" || table !== "grocery_list_items") return;
      if (++waiting === 2) release();
      await both;
    };
    await Promise.all([update(), update()]);
    expect(waiting).toBe(2);
    expect(shown()).toEqual(["Eggs x15", "Onion x1", "Spinach 200 g"]);
  });

  it("looks again when the other phone changed the same row first", async () => {
    setItems(row("a", "Onion", { is_manual: false, quantity: 1 }));
    plan({ soup: [ingredient("onion", 1)] });
    let once = true;
    current.db.hooks.before = (method, table) => {
      if (method !== "PATCH" || table !== "grocery_list_items" || !once) return;
      once = false;
      stored().push(row("b", "Onion", { is_manual: false, quantity: 1, match_key: "onion|" }));
    };
    await update();
    expect(stored().map((r) => r.id)).toEqual(["b"]);
  });

  it("a failure partway loses nothing and still counts as out of date", async () => {
    plan({ soup: [ingredient("onion", 1)] });
    await update();
    plan({ stew: [ingredient("carrot", 1)] });
    current.db.hooks.before = (method, table) =>
      method === "POST" && table === "grocery_list_items" ? new Response('{"message":"boom"}', { status: 500 }) : undefined;
    expect((await post()).status).toBe(500);
    expect(shown()).toEqual(["Onion x1"]);
    expect(await listPlan()).toMatchObject({ builtFrom: { soup: null }, planned: { stew: null } });
    current.db.hooks.before = undefined;
    await update();
    expect(shown()).toEqual(["Carrot x1"]);
  });
});

describe("GET what the list was built from", () => {
  it("records recipes and servings", async () => {
    plan({ a: { servings: 4, ingredients: [] }, b: [] });
    expect(await listPlan()).toEqual({ builtFrom: {}, planned: { a: 4, b: null }, completed: false });
    const { list } = await update();
    expect(list.builtFrom).toEqual({ a: 4, b: null });
    expect((await listPlan()).builtFrom).toEqual({ a: 4, b: null });
    expect(current.db.tables.grocery_lists[0].meal_plan_id).toBe("p1");
  });

  it("falls back to the recipes on the items of an older list, and says when a week is done", async () => {
    setItems(row("a", "Onion", { is_manual: false, recipe_ids: ["soup", "stew"] }), row("b", "Leek", { is_manual: false, recipe_ids: ["soup"] }));
    current.db.tables.grocery_lists[0].status = "completed";
    expect(await listPlan()).toEqual({ builtFrom: { soup: null, stew: null }, planned: {}, completed: true });
  });

  it("creates no list for a week without one", async () => {
    current.db.tables.grocery_lists = [];
    expect(await listPlan()).toEqual({ builtFrom: null, planned: {}, completed: false });
    expect(current.db.writes).toEqual([]);
  });

  it("rejects a week that isn't one", async () => {
    expect((await getListPlan(new NextRequest("http://x/api?week=2026-12-28"))).status).toBe(400);
  });
});

it("planning a recipe twice gives the meal that is already there", async () => {
  plan({ soup: { servings: 6, ingredients: [] } });
  current.db.tables.recipes = [{ id: "soup", household_id: "h1" }];
  const res = await planRecipe(new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ weekStart: WEEK, recipeId: "soup", mealType: "lunch" }) }));
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({ planId: "p1", id: "m-soup", mealType: "dinner", servingsOverride: 6 });
  expect(current.db.tables.meal_plan_recipes).toHaveLength(1);
});

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

// The real query builder over a fake network, so the requests are the real ones
const network = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createClient("http://db.test", "key", { global: { fetch: network } }),
}));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1", getUser: async () => ({ id: "u1" }) }));

import { GET as getPlan } from "../meal-plans/route";
import { POST as planRecipe } from "../meal-plans/recipes/route";
import { POST as createRecipe } from "../recipes/route";
import { POST as saveShared } from "../share/[token]/save/route";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const post = (body: unknown) => new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) });
/** Answers by table; every request is recorded */
let tables: Record<string, (method: string, url: URL) => Response>;
const sent = (table: string, method: string) =>
  network.mock.calls.filter(([url, init]) => new URL(String(url)).pathname.endsWith(`/${table}`) && init.method === method);

beforeEach(() => {
  tables = {};
  vi.spyOn(console, "error").mockImplementation(() => {});
  network.mockReset();
  network.mockImplementation(async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    return tables[url.pathname.split("/").pop()!](init.method!, url);
  });
});

describe("planning a recipe", () => {
  const plan = { id: "p1", household_id: "h1", week_start: "2026-12-27", notes: null, created_at: "", updated_at: "" };
  const add = (over: object = {}) => planRecipe(post({ weekStart: "2026-12-27", recipeId: "r1", mealType: "dinner", ...over }));
  beforeEach(() => {
    tables.meal_plans = () => json([plan]);
    tables.meal_plan_recipes = () => json({ id: "m1" }, 201);
  });

  it("adds one of the household's own recipes", async () => {
    tables.recipes = () => json([{ id: "r1" }]);
    expect((await add()).status).toBe(201);
    expect(new URL(String(sent("recipes", "GET")[0][0])).searchParams.get("household_id")).toBe("eq.h1");
  });

  it("answers 404 for another household's recipe, and adds nothing", async () => {
    tables.recipes = () => json([]);
    const res = await add();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Recipe not found" });
    expect(sent("meal_plan_recipes", "POST")).toHaveLength(0);
  });

  it.each([{ mealType: "brunch" }, { recipeId: { a: 1 } }])("rejects %j", async (over) => {
    expect((await add(over)).status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("still opens a plan that has a recipe you can't see", async () => {
    const row = { id: "m1", household_id: "h1", meal_plan_id: "p1", recipe_id: "r1", day_of_week: 0, meal_type: "dinner", servings_override: null };
    tables.meal_plan_recipes = () => json([{ ...row, recipe: null }, { ...row, id: "m2", recipe: { id: "r2", title: "Soup" } }]);
    const res = await getPlan(new NextRequest("http://x/api?week=2026-12-27"));
    expect(res.status).toBe(200);
    expect((await res.json()).meals.map((m: { id: string }) => m.id)).toEqual(["m2"]);
  });
});

describe("saving a new recipe", () => {
  const recipe = { title: "Soup", ingredients: [{ name: "salt", quantity: null, unit: null, preparation: null, category: "spice", raw: "salt" }], instructions: ["Simmer"] };

  it("saves only known fields, in the caller's household", async () => {
    tables.recipes = () => json({ id: "r1" }, 201);
    const res = await createRecipe(post({ ...recipe, sourceUrl: "javascript:alert(1)", household_id: "h2", id: "x" }));
    expect(res.status).toBe(201);
    const row = JSON.parse(sent("recipes", "POST")[0][1].body);
    expect(row).toMatchObject({ title: "Soup", source_url: null, household_id: "h1" });
    expect(row).not.toHaveProperty("id");
  });

  it("explains what is wrong with a bad one", async () => {
    const res = await createRecipe(post({ ...recipe, title: "x".repeat(201) }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Title is too long (200 characters at most)" });
  });

  it("doesn't pass on database errors", async () => {
    tables.recipes = () => json({ message: "relation recipes: secret detail" }, 400);
    const res = await createRecipe(post(recipe));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to create recipe" });
  });
});

describe("saving a shared recipe", () => {
  const save = () => saveShared(post({}), { params: Promise.resolve({ token: "a".repeat(22) }) });
  it.each([
    ["This link is no longer active", 404, "This link is no longer active"],
    ["No active household", 400, "No active household"],
    ["secret detail", 500, "Failed to save recipe"],
  ])("turns %j into %i", async (message, status, error) => {
    tables.save_shared_recipe = () => json({ message }, 400);
    const res = await save();
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });
});

it("no route answers with a caught error's own message", () => {
  const api = join(process.cwd(), "src/app/api");
  const routes = readdirSync(api, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("route.ts"));
  expect(routes.length).toBeGreaterThan(25);
  const leaks = routes.filter((f) => /instanceof Error\s*\?\s*error\.message/.test(readFileSync(join(api, f), "utf8")));
  expect(leaks).toEqual([]);
});

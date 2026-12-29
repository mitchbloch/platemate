import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/mealPlans", () => ({
  getMealPlanWithRecipes: vi.fn(async () => ({ plan: null, meals: [] })),
  createMealPlan: vi.fn(async () => "p"),
  getMealPlanByWeek: vi.fn(async () => ({ id: "p" })),
  addRecipeToMealPlan: vi.fn(async () => "m"),
}));
vi.mock("@/lib/groceryList", () => ({
  getOrCreateGroceryListByWeek: vi.fn(async () => ({ list: { id: "l" }, items: [] })),
  generateGroceryItems: vi.fn(), mergeRecipeItemsIntoList: vi.fn(),
}));
vi.mock("@/lib/pantryItems", () => ({ getPantryItems: vi.fn(async () => []) }));

import * as grocery from "../grocery-lists/route";
import * as plans from "../meal-plans/route";
import * as planRecipes from "../meal-plans/recipes/route";
import { getOrCreateGroceryListByWeek } from "@/lib/groceryList";
import { createMealPlan } from "@/lib/mealPlans";

const get = (week: string) => new NextRequest(`http://x/api?week=${week}`);
const post = (weekStart: string) =>
  new NextRequest("http://x/api", { method: "POST", body: JSON.stringify({ weekStart, recipeId: "r", mealType: "dinner" }) });

describe("week parameters", () => {
  it.each(["2026-12-28", "2026-02-30", "nope"])("reject %s without creating anything", async (week) => {
    const responses = await Promise.all([
      grocery.GET(get(week)), grocery.POST(post(week)), plans.GET(get(week)), plans.POST(post(week)), planRecipes.POST(post(week)),
    ]);
    expect(responses.map((r) => r.status)).toEqual([400, 400, 400, 400, 400]);
    expect(getOrCreateGroceryListByWeek).not.toHaveBeenCalled();
    expect(createMealPlan).not.toHaveBeenCalled();
  });
  it("accept a real Sunday", async () => {
    expect((await grocery.GET(get("2026-12-27"))).status).toBe(200);
    expect((await plans.GET(get("2026-12-27"))).status).toBe(200);
    expect((await planRecipes.POST(post("2026-12-27"))).status).toBe(201);
  });
});

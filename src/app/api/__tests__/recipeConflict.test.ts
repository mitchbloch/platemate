// Two people editing one recipe, and what deleting it removes
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fakePostgrest } from "@/test/fakePostgrest";

const current = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import("@/test/fakePostgrest").fakePostgrest> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createClient("http://db.test", "key", { global: { fetch: (...args) => current.db.fetch(...args) } }),
}));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1", getUser: async () => ({ id: "u1" }) }));

import { PATCH } from "../recipes/[id]/route";
import { GET as usage } from "../recipes/[id]/usage/route";

const V1 = "2026-12-29T10:00:00.123456+00:00";
const V2 = "2026-12-29T10:05:00.654321+00:00";
const ctx = (id = "r1") => ({ params: Promise.resolve({ id }) });
const patch = (body: object, id?: string) => PATCH(new NextRequest("http://x", { method: "PATCH", body: JSON.stringify(body) }), ctx(id));
const stored = () => current.db.tables.recipes[0];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-30T12:00:00Z"), toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  current.db = fakePostgrest({
    recipes: [{ id: "r1", household_id: "h1", title: "Soup", servings: 2, ingredients: [], instructions: [], updated_at: V1 }],
    meal_plan_recipes: [], recipe_history: [], recipe_ratings: [], recipe_shares: [],
  });
  return () => vi.useRealTimers();
});

describe("saving an edited recipe", () => {
  it("saves over the version the edit started from", async () => {
    expect((await patch({ title: "Leek soup", expectedUpdatedAt: V1 })).status).toBe(200);
    expect(stored()).toMatchObject({ title: "Leek soup" });
    expect(stored()).not.toHaveProperty("expectedUpdatedAt");
  });

  it("stops when there is a newer version", async () => {
    stored().updated_at = V2;
    const res = await patch({ title: "Leek soup", expectedUpdatedAt: V1 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Someone changed this recipe while you were editing", reason: "changed" });
    expect(stored().title).toBe("Soup");
  });

  it("stops when the other save lands at the last moment", async () => {
    current.db.hooks.before = (method) => {
      if (method === "PATCH") Object.assign(stored(), { title: "Theirs", updated_at: V2 });
    };
    expect((await patch({ title: "Mine", expectedUpdatedAt: V1 })).status).toBe(409);
    expect(stored().title).toBe("Theirs");
  });

  it("overwrites when asked to, by leaving the version out", async () => {
    stored().updated_at = V2;
    expect((await patch({ title: "Mine" })).status).toBe(200);
    expect(stored().title).toBe("Mine");
  });

  it("answers 404 for a recipe that is gone, also when it goes at the last moment", async () => {
    expect((await patch({ title: "Mine" }, "other")).status).toBe(404);
    current.db.hooks.before = (method) => {
      if (method === "PATCH") current.db.tables.recipes = [];
    };
    expect((await patch({ title: "Mine" })).status).toBe(404);
  });

  it("rejects a version that isn't text", async () => {
    expect((await patch({ title: "Mine", expectedUpdatedAt: 5 })).status).toBe(400);
  });
});

describe("where a recipe is used", () => {
  const check = async () => (await usage(new Request("http://x"), ctx())).json();
  const planned = (week: string, recipe_id = "r1") => ({ id: week, recipe_id, meal_plans: { week_start: week } });

  it("finds nothing for an unused recipe", async () => {
    expect(await check()).toEqual({ thisWeek: false, laterWeeks: 0, pastWeeks: 0, cooked: false, rated: false, shared: false });
  });

  it("tells past, current and later weeks apart, and ignores stopped links", async () => {
    Object.assign(current.db.tables, {
      meal_plan_recipes: [planned("2026-12-13"), planned("2026-12-20"), planned("2026-12-27"), planned("2027-01-03"), planned("2026-12-06", "r2")],
      recipe_history: [{ id: "c1", recipe_id: "r1" }],
      recipe_ratings: [{ recipe_id: "r1", user_id: "u1" }],
      recipe_shares: [{ id: "s1", recipe_id: "r1", revoked_at: V1 }],
    });
    expect(await check()).toEqual({ thisWeek: true, laterWeeks: 1, pastWeeks: 2, cooked: true, rated: true, shared: false });
    current.db.tables.recipe_shares.push({ id: "s2", recipe_id: "r1", revoked_at: null });
    expect((await check()).shared).toBe(true);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { id: "me" } as { id: string } | null,
  rows: [] as unknown[],
  error: null as Error | null,
  calls: [] as unknown[][],
  names: new Map<string, string>(),
}));
vi.mock("../household", () => ({ getDisplayNames: async () => db.names }));
vi.mock("../supabase/auth", () => ({ getActiveHouseholdId: async () => "hh", getUserId: async () => db.user?.id ?? null }));
vi.mock("../supabase/server", () => ({
  createClient: async () => ({
    from(table: string) {
      db.calls.push(["from", table]);
      const result = () => Promise.resolve({ data: db.rows, error: db.error });
      const q: Record<string, unknown> = { then: (...a: Parameters<Promise<unknown>["then"]>) => result().then(...a) };
      for (const m of ["select", "eq", "order", "upsert", "delete"]) {
        q[m] = (...args: unknown[]) => { db.calls.push([m, ...args]); return q; };
      }
      return q;
    },
  }),
}));

import { clearMyRating, getRatingAverages, getRecipeRatings, setMyRating } from "../recipeRatings";

beforeEach(() => {
  Object.assign(db, { user: { id: "me" }, rows: [], error: null, calls: [], names: new Map() });
});

describe("recipe ratings DAL", () => {
  it("averages only the active household's ratings", async () => {
    db.rows = [{ recipe_id: "a", rating: 4 }, { recipe_id: "a", rating: 5 }];
    expect(await getRatingAverages()).toEqual({ a: 4.5 });
    expect(db.calls).toContainEqual(["eq", "household_id", "hh"]);
  });

  it("splits your rating from the others and names them", async () => {
    db.rows = [{ user_id: "me", rating: 2 }, { user_id: "p", rating: 5 }, { user_id: "q", rating: 1 }];
    db.names = new Map([["p", "Alex"]]);
    expect(await getRecipeRatings("a")).toEqual({
      mine: 2,
      others: [{ userId: "p", name: "Alex", rating: 5 }, { userId: "q", name: "Partner", rating: 1 }],
    });
  });

  it("has no rating of yours until you give one", async () => {
    expect(await getRecipeRatings("a")).toEqual({ mine: null, others: [] });
  });

  it("writes and clears only the signed-in person's rating", async () => {
    await setMyRating({ id: "a", householdId: "h2" }, 3);
    expect(db.calls).toContainEqual([
      "upsert", { recipe_id: "a", user_id: "me", household_id: "h2", rating: 3 }, { onConflict: "recipe_id,user_id" },
    ]);
    await clearMyRating("a");
    expect(db.calls).toContainEqual(["eq", "user_id", "me"]);
  });

  it("passes failures on, and refuses when signed out", async () => {
    db.error = new Error("denied");
    await expect(getRatingAverages()).rejects.toThrow("denied");
    await expect(setMyRating({ id: "a", householdId: "hh" }, 3)).rejects.toThrow("denied");
    db.user = null;
    await expect(getRecipeRatings("a")).rejects.toThrow("Not authenticated");
  });
});

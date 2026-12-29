import { describe, expect, it, vi } from "vitest";

const shared = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("../supabase/anon", () => ({ createAnonClient: () => ({ rpc: async () => ({ data: shared.data, error: null }) }) }));

import { getSharedRecipe, isValidShareToken, newShareToken, rowToRecipeShare, sharePath } from "../recipeShares";

describe("share tokens", () => {
  it("are URL-safe, 128-bit, and unique", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => newShareToken()));
    expect(tokens.size).toBe(200);
    for (const t of tokens) {
      expect(t).toMatch(/^[A-Za-z0-9_-]{22}$/);
    }
  });

  it("build the public path", () => {
    expect(sharePath("abc_DEF-123")).toBe("/r/abc_DEF-123");
  });

  it("reject malformed tokens before they reach the database", () => {
    expect(isValidShareToken(newShareToken())).toBe(true);
    for (const bad of ["", "short", "has space", "semi;colon", "a".repeat(65), "../etc", "tok?x=1"]) {
      expect(isValidShareToken(bad)).toBe(false);
    }
  });
});

describe("rowToRecipeShare", () => {
  it("converts a row and defaults the counters", () => {
    expect(rowToRecipeShare({ id: "s1", recipe_id: "r1", token: "t", view_count: null, save_count: 2, revoked_at: null, created_at: "2026-01-01" })).toEqual({
      id: "s1", recipeId: "r1", token: "t", viewCount: 0, saveCount: 2, revokedAt: null, createdAt: "2026-01-01",
    });
  });
});

describe("getSharedRecipe", () => {
  it("makes someone else's malformed recipe safe to show", async () => {
    shared.data = { recipeId: "r1", sharedBy: "Sam", recipe: { title: "Soup", servings: 2, sourceUrl: "javascript:alert(1)", ingredients: [{ name: {} }, { name: "salt" }], instructions: "x", nutrition: 5, dietaryFlags: null, tags: {} } };
    const result = await getSharedRecipe("a".repeat(22));
    expect(result).toMatchObject({ recipeId: "r1", sharedBy: "Sam" });
    expect(result!.recipe).toMatchObject({ title: "Soup", sourceUrl: null, ingredients: [{ name: "salt", raw: "salt" }], instructions: [], nutrition: null, dietaryFlags: [], tags: [] });
  });
});

import { describe, expect, it } from "vitest";
import { isListOutdated, planSnapshot } from "../listPlan";

describe("isListOutdated", () => {
  const built = planSnapshot([{ recipeId: "a", servingsOverride: null }, { recipeId: "b", servingsOverride: 4 }]);

  it("is false for the same recipes and servings, in any order", () => {
    expect(isListOutdated(built, { b: 4, a: null })).toBe(false);
  });

  it.each([
    ["a recipe was added", { a: null, b: 4, c: null }],
    ["a recipe was removed", { a: null }],
    ["a recipe was swapped", { a: null, c: 4 }],
    ["servings changed", { a: 2, b: 4 }],
    ["servings were put back to the recipe's own", { a: null, b: null }],
    ["nothing is planned any more", {}],
  ])("is true when %s", (_, planned) => {
    expect(isListOutdated(built, planned)).toBe(true);
  });

  it("is false for a list that was never built from a plan", () => {
    expect(isListOutdated(null, { a: null })).toBe(false);
    expect(isListOutdated({}, { a: null })).toBe(false);
  });
});

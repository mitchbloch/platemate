import { describe, expect, it } from "vitest";
import { rowToRecipe } from "../recipes";

describe("rowToRecipe", () => {
  it("converts every snake_case column to the Recipe shape", () => {
    // Regression: pages that skipped this converter rendered undefined for
    // mealType/totalTimeMinutes/isSlowCooker/sourceUrl — "edits don't save".
    const recipe = rowToRecipe({
      id: "r1",
      household_id: "h1",
      title: "Tacos",
      source_url: "https://example.com",
      source_name: "Example",
      description: null,
      cuisine: "mexican",
      meal_type: "dinner",
      difficulty: "easy",
      servings: 4,
      total_time_minutes: 25,
      ingredients: [],
      instructions: ["x"],
      nutrition: null,
      dietary_flags: null,
      tags: ["a"],
      image_url: null,
      is_slow_cooker: true,
      created_at: "2026-01-01",
      updated_at: "2026-01-02",
    });
    expect(recipe).toEqual({
      id: "r1",
      householdId: "h1",
      title: "Tacos",
      sourceUrl: "https://example.com",
      sourceName: "Example",
      description: null,
      cuisine: "mexican",
      mealType: "dinner",
      difficulty: "easy",
      servings: 4,
      totalTimeMinutes: 25,
      ingredients: [],
      instructions: ["x"],
      nutrition: null,
      nutritionStale: false,
      dietaryFlags: [],
      tags: ["a"],
      imageUrl: null,
      isSlowCooker: true,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-02",
    });
    // Nothing snake_case leaks through
    expect(Object.keys(recipe).some((k) => k.includes("_"))).toBe(false);
  });

  it("turns a malformed row into a recipe the pages can show", () => {
    const recipe = rowToRecipe({
      id: "r1", household_id: "h1", title: {}, source_url: "javascript:alert(1)", image_url: "data:x", description: 5,
      cuisine: "martian", meal_type: null, difficulty: [], servings: 0, total_time_minutes: "x",
      ingredients: [{ name: {} }, null, "salt", { name: "rice", quantity: "2", unit: {}, preparation: [], category: "x", raw: {}, shoppingName: {} }],
      instructions: ["Stir", {}, null], nutrition: "x", dietary_flags: ["vegan", "free-money"], tags: ["a", {}], is_slow_cooker: "yes",
    });
    expect(recipe).toMatchObject({
      title: "Untitled recipe", sourceUrl: null, imageUrl: null, description: null,
      cuisine: "other", mealType: "dinner", difficulty: "medium", servings: 1, totalTimeMinutes: null,
      ingredients: [{ name: "rice", quantity: null, unit: null, preparation: null, category: "other", raw: "rice", shoppingName: null }],
      instructions: ["Stir"], nutrition: null, dietaryFlags: ["vegan"], tags: ["a"], isSlowCooker: false,
    });
    for (const bad of ["x", {}, null, undefined]) {
      expect(rowToRecipe({ ingredients: bad, instructions: bad, tags: bad, dietary_flags: bad })).toMatchObject({ ingredients: [], instructions: [], tags: [], dietaryFlags: [] });
    }
  });

  it("leaves a normal stored ingredient exactly as it is", () => {
    const old = { name: "Rice", quantity: 1.5, unit: "cup", preparation: null, category: "grain", raw: "1 1/2 cups Rice" };
    const recent = { ...old, shoppingName: "rice" };
    expect(rowToRecipe({ ingredients: [old, recent] }).ingredients).toEqual([old, recent]);
  });
});

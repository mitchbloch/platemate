import { describe, expect, it } from "vitest";
import { matchesRecipeQuery } from "../recipeSearch";
import { nutritionWarnings } from "../nutritionChecks";
import { RECIPE_SUMMARY_COLUMNS, rowToRecipe, rowToRecipeSummary } from "../recipes";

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

describe("rowToRecipeSummary", () => {
  const nutrition = { calories: 500, protein: 30, carbs: 50, fat: 20, saturatedFat: 5, fiber: 5, sodium: 600, cholesterol: 0 };
  const row = {
    id: "r1", household_id: "h1", title: "Tacos", source_url: "https://example.com", source_name: "Example", description: "Good",
    cuisine: "mexican", meal_type: "dinner", difficulty: "easy", servings: 4, total_time_minutes: 25,
    ingredients: [{ name: "chicken thighs", quantity: 2, unit: "lb", preparation: "diced", category: "meat", raw: "2 lb chicken thighs", shoppingName: "chicken" }],
    instructions: ["Fry the chicken"], nutrition, nutrition_stale: true, dietary_flags: ["high-protein"], tags: ["quick"],
    image_url: "https://example.com/a.jpg", is_slow_cooker: true, created_at: "2026-01-01", updated_at: "2026-01-02",
  };

  it("keeps what a list shows, and nothing else", () => {
    expect(rowToRecipeSummary(row)).toEqual({
      id: "r1", title: "Tacos", cuisine: "mexican", mealType: "dinner", servings: 4, totalTimeMinutes: 25,
      ingredients: [{ name: "chicken thighs", category: "meat" }],
      nutrition: rowToRecipe(row).nutrition, nutritionStale: true, dietaryFlags: rowToRecipe(row).dietaryFlags, tags: ["quick"], isSlowCooker: true,
    });
  });

  // A column missing from the query would silently show as empty
  it("asks the database for every column it reads", () => {
    const columns = RECIPE_SUMMARY_COLUMNS.split(", ");
    const selected = Object.fromEntries(Object.entries(row).filter(([column]) => columns.includes(column)));
    expect(Object.keys(selected)).toHaveLength(columns.length);
    expect(rowToRecipeSummary(selected)).toEqual(rowToRecipeSummary(row));
  });

  it("is enough for search and for the nutrition warnings", () => {
    const summary = rowToRecipeSummary(row);
    expect(matchesRecipeQuery(summary, "thighs quick mexican")).toBe(true);
    expect(nutritionWarnings(summary)).toEqual(nutritionWarnings(rowToRecipe(row)));
    expect(nutritionWarnings(summary)).toContain("0 mg cholesterol, but it contains chicken thighs");
  });
});

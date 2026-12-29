import { describe, expect, it } from "vitest";
import { cleanStoredRecipe, httpUrl, ingredientRaw, validateRecipeCreate, validateRecipeUpdate } from "../recipeValidation";

const ingredient = (over: Record<string, unknown> = {}) => ({
  name: "greek yogurt",
  quantity: 1,
  unit: "cup",
  preparation: null,
  category: "dairy",
  raw: "1 cup greek yogurt",
  ...over,
});

describe("validateRecipeUpdate", () => {
  it("accepts a full editor payload and trims strings", () => {
    const result = validateRecipeUpdate({
      title: "  Shrimp Tacos ",
      description: " ",
      cuisine: "mexican",
      mealType: "dinner",
      difficulty: "easy",
      servings: 4,
      totalTimeMinutes: 30,
      ingredients: [ingredient()],
      instructions: ["Cook", "  ", "Serve"],
      tags: ["quick", " quick ", "weeknight"],
      isSlowCooker: false,
    });
    expect(result).toEqual({
      ok: true,
      updates: {
        title: "Shrimp Tacos",
        description: null,
        cuisine: "mexican",
        mealType: "dinner",
        difficulty: "easy",
        servings: 4,
        totalTimeMinutes: 30,
        ingredients: [ingredient()],
        instructions: ["Cook", "Serve"],
        tags: ["quick", "weeknight"],
        isSlowCooker: false,
      },
    });
  });

  it("only touches keys present in the body", () => {
    const result = validateRecipeUpdate({ mealType: "dinner" });
    expect(result).toEqual({ ok: true, updates: { mealType: "dinner" } });
  });

  it("ignores keys the user may not edit", () => {
    const result = validateRecipeUpdate({ title: "X", household_id: "evil", nutrition: { calories: 1 } });
    expect(result).toEqual({ ok: true, updates: { title: "X" } });
  });

  it("rejects rather than coerces a bad meal type", () => {
    // Coercing would recreate the "saved Dinner, got Breakfast" bug
    expect(validateRecipeUpdate({ mealType: "brunch" })).toEqual({ ok: false, error: "Invalid meal type" });
  });

  it("rejects servings below 1 (DB CHECK constraint would 500 otherwise)", () => {
    expect(validateRecipeUpdate({ servings: 0 }).ok).toBe(false);
    expect(validateRecipeUpdate({ servings: 2.5 }).ok).toBe(false);
    expect(validateRecipeUpdate({ servings: "4" }).ok).toBe(false);
  });

  it("stores an explicit 0 total time as 0 (validate, never coerce)", () => {
    expect(validateRecipeUpdate({ totalTimeMinutes: 0 })).toEqual({ ok: true, updates: { totalTimeMinutes: 0 } });
    expect(validateRecipeUpdate({ totalTimeMinutes: null })).toEqual({ ok: true, updates: { totalTimeMinutes: null } });
    expect(validateRecipeUpdate({ totalTimeMinutes: -5 }).ok).toBe(false);
  });

  it("requires every ingredient to have a name and valid category", () => {
    expect(validateRecipeUpdate({ ingredients: [ingredient({ name: " " })] })).toEqual({
      ok: false,
      error: "Ingredient 1 needs a name",
    });
    expect(validateRecipeUpdate({ ingredients: [ingredient({ category: "snacks" })] }).ok).toBe(false);
    expect(validateRecipeUpdate({ ingredients: [] }).ok).toBe(false);
  });

  it("normalizes empty unit/prep to null and rebuilds a missing raw line", () => {
    const result = validateRecipeUpdate({
      ingredients: [ingredient({ unit: " ", preparation: "", raw: "", quantity: 2 })],
    });
    expect(result).toEqual({
      ok: true,
      updates: {
        ingredients: [{ name: "greek yogurt", quantity: 2, unit: null, preparation: null, category: "dairy", raw: "2 greek yogurt" }],
      },
    });
  });

  it("carries a shopping name only when the caller sent one", () => {
    const withKey = validateRecipeUpdate({ ingredients: [ingredient({ shoppingName: " Greek Yogurt " })] });
    expect(withKey.ok && withKey.updates.ingredients?.[0].shoppingName).toBe("greek yogurt");
    const cleared = validateRecipeUpdate({ ingredients: [ingredient({ shoppingName: null })] });
    expect(cleared.ok && cleared.updates.ingredients?.[0].shoppingName).toBeNull();
    const absent = validateRecipeUpdate({ ingredients: [ingredient()] });
    expect(absent.ok && "shoppingName" in absent.updates.ingredients![0]).toBe(false);
    expect(validateRecipeUpdate({ ingredients: [ingredient({ shoppingName: 5 })] }).ok).toBe(false);
  });

  it("rejects an empty payload and non-object bodies", () => {
    expect(validateRecipeUpdate({})).toEqual({ ok: false, error: "Nothing to update" });
    expect(validateRecipeUpdate(null).ok).toBe(false);
    expect(validateRecipeUpdate([]).ok).toBe(false);
  });
});

describe("size limits", () => {
  const many = <T,>(n: number, item: T): T[] => Array.from({ length: n }, () => item);
  it.each([
    [{ title: "x".repeat(201) }, "Title is too long (200 characters at most)"],
    [{ description: "x".repeat(2001) }, "Description is too long (2,000 characters at most)"],
    [{ ingredients: many(101, ingredient()) }, "A recipe can have at most 100 ingredients"],
    [{ ingredients: [ingredient({ name: "x".repeat(121) })] }, "Ingredient 1's name is too long (120 characters at most)"],
    [{ ingredients: [ingredient({ unit: "x".repeat(61) })] }, "Ingredient 1's unit is too long (60 characters at most)"],
    [{ ingredients: [ingredient({ preparation: "x".repeat(301) })] }, "Ingredient 1's preparation is too long (300 characters at most)"],
    [{ instructions: many(101, "Stir") }, "A recipe can have at most 100 steps"],
    [{ instructions: ["Stir", "x".repeat(2001)] }, "Step 2 is too long (2,000 characters at most)"],
    [{ tags: Array.from({ length: 31 }, (_, i) => `t${i}`) }, "A recipe can have at most 30 tags"],
    [{ tags: ["x".repeat(41)] }, "Tag 1 is too long (40 characters at most)"],
    [{ servings: 1001 }, "Servings can be at most 1,000"],
    [{ totalTimeMinutes: 100_001 }, "Total time can be at most 100,000 minutes"],
  ])("rejects %#", (body, error) => expect(validateRecipeUpdate(body)).toEqual({ ok: false, error }));

  it("shortens the source line, which nobody can edit", () => {
    const result = validateRecipeUpdate({ ingredients: [ingredient({ raw: "x".repeat(500) })] });
    expect(result.ok && result.updates.ingredients![0].raw).toHaveLength(300);
    // Half an emoji can't be stored
    const emoji = validateRecipeUpdate({ ingredients: [ingredient({ raw: `${"x".repeat(299)}\u{1F35C}` })] });
    expect(emoji.ok && emoji.updates.ingredients![0].raw).toBe("x".repeat(299));
  });

  it("lets a recipe saved before the limits keep its size, but not grow", () => {
    const stored = cleanStoredRecipe({
      title: "x".repeat(250),
      ingredients: many(120, ingredient({ name: "y".repeat(150), raw: "z".repeat(400) })),
      instructions: many(110, "s".repeat(2500)),
      tags: Array.from({ length: 35 }, (_, i) => `${i}`.padEnd(50, "t")),
    });
    const body = { title: stored.title, ingredients: stored.ingredients, instructions: stored.instructions, tags: stored.tags };
    expect(validateRecipeUpdate(body, stored)).toEqual({ ok: true, updates: body });
    expect(validateRecipeUpdate({ title: "x".repeat(251) }, stored).ok).toBe(false);
    expect(validateRecipeUpdate({ ingredients: many(121, ingredient()) }, stored).ok).toBe(false);
    expect(validateRecipeUpdate(body).ok).toBe(false);
  });
});

const nutrition = { calories: 400, protein: 20, carbs: 40, fat: 15, saturatedFat: 4, cholesterol: 30, fiber: 6, sodium: 500 };

describe("validateRecipeCreate", () => {
  const body = (over: Record<string, unknown> = {}) => ({ title: "Soup", ingredients: [ingredient()], instructions: ["Simmer"], ...over });
  const create = (over: Record<string, unknown>) => {
    const result = validateRecipeCreate(body(over));
    if (!result.ok) throw new Error(result.error);
    return result.recipe;
  };

  it("keeps everything an import sends", () => {
    const recipe = {
      ...body(), description: "Good", cuisine: "indian", mealType: "lunch", difficulty: "hard", servings: 6, totalTimeMinutes: 40,
      nutrition, dietaryFlags: ["vegan"], tags: ["quick"], imageUrl: "https://x.com/a.jpg", isSlowCooker: true,
      sourceName: "X", sourceUrl: "https://x.com/soup?id=1", nutritionStale: true,
    };
    expect(validateRecipeCreate({ ...recipe, household_id: "evil", id: "evil" })).toEqual({ ok: true, recipe });
  });

  it("fills in what is missing", () => {
    expect(create({})).toEqual({
      ...body(), description: null, cuisine: "other", mealType: "dinner", difficulty: "medium", servings: 4, totalTimeMinutes: null,
      nutrition: null, dietaryFlags: [], tags: [], imageUrl: null, isSlowCooker: false, sourceName: null, sourceUrl: null, nutritionStale: false,
    });
  });

  it.each([null, [], "x", {}, { title: "Soup" }, body({ title: " " }), body({ ingredients: "x" }), body({ ingredients: [ingredient({ name: {} })] }), body({ instructions: [{}] }), body({ title: "x".repeat(201) })])(
    "rejects %#",
    (bad) => expect(validateRecipeCreate(bad).ok).toBe(false),
  );

  it("drops links that aren't web addresses", () => {
    for (const bad of ["javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "not a link", 5]) {
      expect(create({ sourceUrl: bad, imageUrl: bad })).toMatchObject({ sourceUrl: null, imageUrl: null });
    }
    expect(httpUrl(" http://x.com/a ")).toBe("http://x.com/a");
    expect(httpUrl(`https://x.com/${"a".repeat(3000)}`)).toBeNull();
  });

  it("doesn't save partly invalid nutrition as if it were complete", () => {
    for (const bad of ["x", [], { ...nutrition, sodium: -1 }, { ...nutrition, cholesterol: undefined }, { ...nutrition, fat: "3" }]) {
      expect(create({ nutrition: bad }).nutrition).toBeNull();
    }
    expect(create({ nutrition: { ...nutrition, extra: "x" } }).nutrition).toEqual(nutrition);
  });
});

describe("ingredientRaw", () => {
  it("joins the structured fields the way the source line would read", () => {
    expect(ingredientRaw({ quantity: 2, unit: "tbsp", name: "olive oil", preparation: null })).toBe("2 tbsp olive oil");
    expect(ingredientRaw({ quantity: 1, unit: null, name: "onion", preparation: "diced" })).toBe("1 onion, diced");
    expect(ingredientRaw({ quantity: null, unit: null, name: "salt", preparation: null })).toBe("salt");
  });
});

import { describe, expect, it } from "vitest";
import { compareHeartHealthy, nutritionWarnings, withNutrientFlags } from "../nutritionChecks";
import type { Ingredient, IngredientCategory, NutritionInfo } from "../types";

const nutrition = (over: Partial<NutritionInfo> = {}): NutritionInfo => ({
  calories: 480, protein: 30, carbs: 45, fat: 20, saturatedFat: 4, cholesterol: 80, fiber: 5, sodium: 500, ...over,
});
const ingredient = (name: string, category: IngredientCategory = "other"): Ingredient => ({
  name, quantity: 1, unit: null, preparation: null, category, raw: name,
});
const warningsFor = (over: Partial<NutritionInfo>, ...ingredients: Ingredient[]) =>
  nutritionWarnings({ nutrition: nutrition(over), ingredients });

describe("nutritionWarnings", () => {
  it.each([
    ["chicken and rice", nutrition(), [ingredient("chicken thighs", "meat"), ingredient("rice", "grain")]],
    ["lentil soup", nutrition({ calories: 330, protein: 18, carbs: 50, fat: 6, saturatedFat: 0.8, cholesterol: 0, sodium: 620 }),
      [ingredient("lentils"), ingredient("carrots", "produce"), ingredient("olive oil", "oil-vinegar"), ingredient("salt", "spice")]],
    ["salmon", nutrition({ calories: 420, protein: 36, carbs: 12, fat: 25, saturatedFat: 5, cholesterol: 95, sodium: 390 }),
      [ingredient("salmon", "seafood"), ingredient("butter", "dairy")]],
  ])("accepts plausible numbers (%s)", (_, n, ingredients) => {
    expect(nutritionWarnings({ nutrition: n, ingredients })).toEqual([]);
  });

  it.each<[string, Partial<NutritionInfo>, RegExp]>([
    ["saturated fat above total fat", { saturatedFat: 21 }, /higher than total fat/],
    ["calories that don't add up", { calories: 900 }, /Calories don't match/],
    ["a whole recipe's calories", { calories: 3000, protein: 180, carbs: 280, fat: 125 }, /Calories looks too high/],
    ["a whole recipe's sodium", { sodium: 5200 }, /Sodium looks too high/],
    ["a whole recipe's cholesterol", { cholesterol: 1100 }, /Cholesterol looks too high/],
    ["a whole recipe's saturated fat", { calories: 1200, fat: 100, saturatedFat: 61 }, /Saturated fat looks too high/],
  ])("doubts %s", (_, over, message) => {
    expect(warningsFor(over)).toEqual([expect.stringMatching(message)]);
  });

  it.each([
    ["chicken apple sausage", "meat"], ["shrimp", "seafood"], ["Greek yogurt", "dairy"], ["large eggs", "other"], ["cheese ravioli", "frozen"],
  ] as const)("doubts 0 mg cholesterol with %s", (name, category) => {
    expect(warningsFor({ cholesterol: 0 }, ingredient(name, category))).toEqual([`0 mg cholesterol, but it contains ${name}`]);
  });
  it.each([
    ["peanut butter", "condiment"], ["coconut cream", "canned"], ["oat milk", "dairy"], ["eggplant", "produce"], ["egg whites", "dairy"],
    ["butternut squash", "produce"], ["firm tofu", "meat"], ["vegan cheese", "dairy"], ["chicken broth", "meat"], ["butter beans", "canned"],
  ] as const)("accepts 0 mg cholesterol with %s", (name, category) => {
    expect(warningsFor({ cholesterol: 0 }, ingredient(name, category))).toEqual([]);
  });

  it("doubts 0 mg sodium only for a real ingredient list", () => {
    const items = ["a", "b", "c", "d"].map((n) => ingredient(n));
    expect(warningsFor({ sodium: 0 }, ...items)).toEqual([expect.stringMatching(/0 mg sodium/)]);
    expect(warningsFor({ sodium: 0 }, ...items.slice(1))).toEqual([]);
  });

  it("reports missing, empty and out-of-date nutrition", () => {
    const zero = Object.fromEntries(Object.keys(nutrition()).map((k) => [k, 0])) as unknown as NutritionInfo;
    expect(nutritionWarnings({ nutrition: null, ingredients: [] })).toEqual(["No nutrition data"]);
    expect(nutritionWarnings({ nutrition: zero, ingredients: [ingredient("beef", "meat")] })).toEqual(["Every value is 0"]);
    expect(nutritionWarnings({ nutrition: nutrition(), ingredients: [], nutritionStale: true })).toEqual([
      "The ingredients changed after this was estimated",
    ]);
  });
});

describe("withNutrientFlags", () => {
  const low = nutrition({ calories: 250, protein: 10, carbs: 45, fat: 3, saturatedFat: 2, cholesterol: 20, sodium: 140 });

  it("takes the two nutrition labels from the numbers, and keeps the rest", () => {
    expect(withNutrientFlags(["vegan"], { nutrition: low, ingredients: [] })).toEqual(["vegan", "low-sodium", "low-cholesterol"]);
    expect(withNutrientFlags(["gluten-free", "low-cholesterol", "low-sodium"], { nutrition: nutrition({ cholesterol: 60 }), ingredients: [] }))
      .toEqual(["gluten-free"]);
  });
  it.each([{ cholesterol: 21 }, { saturatedFat: 2.1 }])("isn't low-cholesterol with %o", (over) => {
    expect(withNutrientFlags([], { nutrition: { ...low, ...over }, ingredients: [] })).toEqual(["low-sodium"]);
  });
  it("gives doubtful numbers no label", () => {
    const wrongZero = { nutrition: { ...low, cholesterol: 0 }, ingredients: [ingredient("beef", "meat")] };
    expect(withNutrientFlags(["low-cholesterol", "nut-free"], wrongZero)).toEqual(["nut-free"]);
    expect(withNutrientFlags(["low-cholesterol"], { nutrition: null, ingredients: [] })).toEqual([]);
  });
});

describe("compareHeartHealthy", () => {
  it("puts fewest flags first, then least saturated fat, and doubtful numbers last", () => {
    const recipes = {
      high: { nutrition: nutrition({ cholesterol: 150, sodium: 1000 }), ingredients: [] },
      wrongZero: { nutrition: nutrition({ cholesterol: 0, saturatedFat: 0 }), ingredients: [ingredient("beef", "meat")] },
      none: { nutrition: null, ingredients: [] },
      leaner: { nutrition: nutrition({ cholesterol: 10, saturatedFat: 1 }), ingredients: [] },
      lean: { nutrition: nutrition({ cholesterol: 10, saturatedFat: 3 }), ingredients: [] },
    };
    const order = Object.entries(recipes).sort(([, a], [, b]) => compareHeartHealthy(a, b)).map(([name]) => name);
    expect(order).toEqual(["leaner", "lean", "high", "wrongZero", "none"]);
  });
});

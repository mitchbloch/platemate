import { describe, expect, it } from "vitest";
import {
  formatNutrient,
  getNutritionFlags,
  nutrientLevels,
  nutritionEdits,
  scaleNutrition,
  weeklyNutritionSummary,
} from "../nutrition";
import type { Ingredient, NutritionInfo } from "../types";

const nutrition = (over: Partial<NutritionInfo> = {}): NutritionInfo => ({
  calories: 500, protein: 30, carbs: 40, fat: 20, saturatedFat: 4, cholesterol: 80, fiber: 5, sodium: 500, ...over,
});
const ingredient = (name: string, quantity: number | null = 1, unit: string | null = "cup"): Ingredient => ({
  name, quantity, unit, preparation: null, category: "other", raw: name,
});

describe("nutrient levels", () => {
  it.each([
    [59, "ok"], [60, "warning"], [99, "warning"], [100, "danger"],
  ])("%i mg cholesterol is %s", (cholesterol, level) => {
    expect(nutrientLevels(nutrition({ cholesterol }))[0]).toEqual({ nutrient: "cholesterol", value: cholesterol, level });
  });

  it("flags only what is moderate or high", () => {
    expect(getNutritionFlags(nutrition({ cholesterol: 10, saturatedFat: 1, sodium: 100 }))).toEqual([]);
    expect(getNutritionFlags(nutrition({ cholesterol: 10, saturatedFat: 8, sodium: 600 }))).toEqual([
      { nutrient: "saturatedFat", value: 8, level: "danger" },
      { nutrient: "sodium", value: 600, level: "warning" },
    ]);
  });

  it("formats without floating point noise", () => {
    expect(formatNutrient("saturatedFat", 18.800000000000004)).toBe("18.8 g");
    expect(formatNutrient("sodium", 1240.4)).toBe("1,240 mg");
  });
});

describe("weeklyNutritionSummary", () => {
  const byNutrient = (...args: Parameters<typeof weeklyNutritionSummary>) =>
    Object.fromEntries(weeklyNutritionSummary(...args).nutrients.map((n) => [n.nutrient, n]));

  // A 10-serving slow cooker lunch and three 4-serving dinners for two people:
  // 5 lunches and 2 of each dinner per person, 11 portions
  const week = [
    { nutrition: nutrition({ cholesterol: 90, saturatedFat: 3, sodium: 700 }), servings: 10 },
    { nutrition: nutrition({ cholesterol: 120, saturatedFat: 6, sodium: 800 }), servings: 4 },
    { nutrition: nutrition({ cholesterol: 40, saturatedFat: 2, sodium: 500 }), servings: 4 },
    { nutrition: nutrition({ cholesterol: 170, saturatedFat: 9, sodium: 1000 }), servings: 4 },
  ];

  it("counts every serving, per person (regression: each recipe counted once)", () => {
    const { cholesterol, saturatedFat, sodium } = byNutrient(week, 2);
    // 5×90 + 2×(120 + 40 + 170) = 1110, budget 11 × 300 × 0.4 = 1320 (84%)
    expect(cholesterol).toMatchObject({ perPerson: 1110, status: "ok", highPortions: 4 });
    expect(cholesterol.budget).toBeCloseTo(1320);
    // 5×3 + 2×(6 + 2 + 9) = 49, budget 11 × 13 × 0.4 = 57.2 (86%)
    expect(saturatedFat).toMatchObject({ perPerson: 49, status: "close", highPortions: 2 });
    expect(saturatedFat.budget).toBeCloseTo(57.2);
    // 5×700 + 2×(800 + 500 + 1000) = 8100, budget 11 × 2300 × 0.4 = 10120
    expect(sodium).toMatchObject({ perPerson: 8100, status: "ok", highPortions: 2 });
    expect(sodium.budget).toBeCloseTo(10120);
  });

  it.each([[1, 2220, 22], [4, 555, 5.5]])("divides by %i people", (size, perPerson, portions) => {
    const { cholesterol } = byNutrient(week, size);
    expect(cholesterol.perPerson).toBe(perPerson);
    expect(cholesterol.budget).toBeCloseTo(portions * 120);
  });

  it("flags saturated fat and sodium too, not only cholesterol (regression)", () => {
    const { cholesterol, saturatedFat, sodium } = byNutrient(
      [{ nutrition: nutrition({ cholesterol: 10, saturatedFat: 9, sodium: 1200 }), servings: 4 }], 2,
    );
    expect([cholesterol.status, saturatedFat.status, sodium.status]).toEqual(["ok", "over", "over"]);
  });

  it("doesn't call a week OK when every recipe is high (regression)", () => {
    const meals = [110, 115, 118, 119].map((cholesterol) => ({ nutrition: nutrition({ cholesterol }), servings: 2 }));
    expect(byNutrient(meals, 2).cholesterol).toMatchObject({ status: "close", highPortions: 4 });
  });

  it("weighs meals by servings, so a big batch counts for more", () => {
    const small = { nutrition: nutrition({ cholesterol: 0 }), servings: 2 };
    const batch = { nutrition: nutrition({ cholesterol: 150 }), servings: 10 };
    expect(byNutrient([small, batch], 2).cholesterol.status).toBe("over"); // 125 a portion
    expect(byNutrient([{ ...small, servings: 10 }, { ...batch, servings: 2 }], 2).cholesterol.status).toBe("ok");
  });

  it("leaves meals without nutrition out of both sides", () => {
    const { nutrients, counted } = weeklyNutritionSummary([week[0], { nutrition: null, servings: 4 }], 2);
    expect(counted).toBe(1);
    expect(nutrients[0]).toMatchObject({ perPerson: 450, budget: 600 });
  });

  it("takes a meal without a serving count as one portion each", () => {
    const { nutrients, unknownServings } = weeklyNutritionSummary([{ nutrition: nutrition(), servings: 0 }], 4);
    expect(unknownServings).toBe(1);
    expect(nutrients[0].perPerson).toBe(80);
  });

  it("handles an empty week", () => {
    const { nutrients, counted } = weeklyNutritionSummary([], 2);
    expect(counted).toBe(0);
    expect(nutrients.every((n) => n.perPerson === 0 && n.status === "ok")).toBe(true);
  });
});

describe("scaleNutrition", () => {
  it("doubles per-serving values when the same dish makes half the servings", () => {
    expect(scaleNutrition(nutrition(), 4, 2)).toEqual({
      calories: 1000, protein: 60, carbs: 80, fat: 40, saturatedFat: 8, cholesterol: 160, fiber: 10, sodium: 1000,
    });
  });
  it("rounds mg to whole numbers and grams to one decimal", () => {
    expect(scaleNutrition(nutrition(), 4, 6)).toMatchObject({ calories: 333, saturatedFat: 2.7, cholesterol: 53 });
  });
  it.each([[0, 4], [4, 0], [4, 4]])("leaves values alone for %i → %i", (from, to) => {
    expect(scaleNutrition(nutrition(), from, to)).toEqual(nutrition());
  });
});

describe("nutritionEdits", () => {
  const current = { servings: 4, ingredients: [ingredient("rice", 2), ingredient("salt", null, null)], nutrition: nutrition() };

  it("rescales for new servings", () => {
    expect(nutritionEdits(current, { servings: 2, ingredients: current.ingredients })).toEqual({
      nutrition: scaleNutrition(nutrition(), 4, 2),
    });
  });
  it.each([
    ["quantity", [ingredient("rice", 3), current.ingredients[1]]],
    ["unit", [ingredient("rice", 2, "lb"), current.ingredients[1]]],
    ["name", [ingredient("barley", 2), current.ingredients[1]]],
    ["a removed line", [current.ingredients[0]]],
  ])("is out of date after a change of %s", (_, ingredients) => {
    expect(nutritionEdits(current, { servings: 4, ingredients })).toEqual({ nutritionStale: true });
  });
  it("ignores order, case, spacing and preparation", () => {
    const ingredients = [current.ingredients[1], { ...ingredient(" Rice ", 2, "Cup"), preparation: "rinsed" }];
    expect(nutritionEdits(current, { ingredients })).toEqual({});
  });
  it("does both when both changed", () => {
    expect(nutritionEdits(current, { servings: 2, ingredients: [ingredient("barley", 2)] })).toEqual({
      nutrition: scaleNutrition(nutrition(), 4, 2),
      nutritionStale: true,
    });
  });
  it.each([[8, 4], [6, 3], [2, 1]])("keeps the values when servings and amounts grow together (%i servings)", (servings, rice) => {
    expect(nutritionEdits(current, { servings, ingredients: [ingredient("rice", rice), current.ingredients[1]] })).toEqual({});
  });
  it("still rescales when no ingredient has an amount to grow", () => {
    const vague = { ...current, ingredients: [ingredient("salt", null, null)] };
    expect(nutritionEdits(vague, { servings: 2, ingredients: vague.ingredients }).nutrition?.calories).toBe(1000);
  });
  it("has nothing to do without nutrition, or for other edits", () => {
    expect(nutritionEdits({ ...current, nutrition: null }, { servings: 2, ingredients: [] })).toEqual({});
    expect(nutritionEdits(current, {})).toEqual({});
  });
});

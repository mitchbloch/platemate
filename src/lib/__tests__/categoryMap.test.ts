import { describe, it, expect } from "vitest";
import {
  categoryToDb,
  INGREDIENT_TO_GROCERY_CATEGORY,
  GROCERY_CATEGORY_LABELS,
  GROCERY_CATEGORY_ORDER,
} from "../categoryMap";
import type { IngredientCategory } from "../types";

describe("INGREDIENT_TO_GROCERY_CATEGORY", () => {
  const ALL_INGREDIENT_CATEGORIES: IngredientCategory[] = [
    "produce",
    "meat",
    "seafood",
    "dairy",
    "grain",
    "canned",
    "spice",
    "oil-vinegar",
    "condiment",
    "frozen",
    "other",
  ];

  it("maps all 11 ingredient categories", () => {
    for (const cat of ALL_INGREDIENT_CATEGORIES) {
      expect(INGREDIENT_TO_GROCERY_CATEGORY[cat]).toBeDefined();
    }
  });

  it("maps meat and seafood to Protein", () => {
    expect(INGREDIENT_TO_GROCERY_CATEGORY["meat"]).toBe("Protein");
    expect(INGREDIENT_TO_GROCERY_CATEGORY["seafood"]).toBe("Protein");
  });

  it("maps produce to Produce", () => {
    expect(INGREDIENT_TO_GROCERY_CATEGORY["produce"]).toBe("Produce");
  });

  it("maps dairy to Dairy", () => {
    expect(INGREDIENT_TO_GROCERY_CATEGORY["dairy"]).toBe("Dairy");
  });

  it("maps pantry categories to Pantry", () => {
    const pantryCategories: IngredientCategory[] = [
      "grain",
      "canned",
      "spice",
      "oil-vinegar",
      "condiment",
    ];
    for (const cat of pantryCategories) {
      expect(INGREDIENT_TO_GROCERY_CATEGORY[cat]).toBe("Pantry");
    }
  });

  it("keeps frozen apart from other", () => {
    expect(INGREDIENT_TO_GROCERY_CATEGORY["frozen"]).toBe("Frozen");
    expect(INGREDIENT_TO_GROCERY_CATEGORY["other"]).toBe("Other");
  });
});

describe("GROCERY_CATEGORY_LABELS", () => {
  it("has labels for all display categories", () => {
    const expected: Record<string, string> = {
      Protein: "Protein",
      Produce: "Produce",
      Dairy: "Dairy",
      Pantry: "Pantry",
      Frozen: "Frozen",
      Other: "Other",
    };
    expect(GROCERY_CATEGORY_LABELS).toEqual(expected);
  });
});

describe("GROCERY_CATEGORY_ORDER", () => {
  it("contains all 6 display categories in the right order", () => {
    expect(GROCERY_CATEGORY_ORDER).toEqual([
      "Protein",
      "Produce",
      "Dairy",
      "Pantry",
      "Frozen",
      "Other",
    ]);
  });
});

describe("categoryToDb", () => {
  // The UI submits the capitalized labels from GROCERY_CATEGORY_LABELS
  // ("Protein", "Produce", "Dairy", "Pantry", "Other"). These must map to
  // IngredientCategory values that round-trip back to the same display
  // category via INGREDIENT_TO_GROCERY_CATEGORY; otherwise edits/adds all
  // collapse to "Other".
  it.each([
    ["Protein", "Produce", "Dairy", "Pantry", "Frozen", "Other"] as const,
  ].flat())("%s round-trips to the same display category", (label) => {
    const db = categoryToDb(label);
    expect(INGREDIENT_TO_GROCERY_CATEGORY[db]).toBe(label);
  });

  it("accepts legacy lowercase display values", () => {
    expect(categoryToDb("protein")).toBe("meat");
    expect(categoryToDb("dairy")).toBe("dairy");
    expect(categoryToDb("pantry")).toBe("grain");
  });

  it("passes valid IngredientCategory values through", () => {
    expect(categoryToDb("meat")).toBe("meat");
    expect(categoryToDb("produce")).toBe("produce");
    expect(categoryToDb("grain")).toBe("grain");
  });

  it("falls back to 'other' for unknown values", () => {
    expect(categoryToDb("nonsense")).toBe("other");
  });
});

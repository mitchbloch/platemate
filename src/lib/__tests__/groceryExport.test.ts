import { describe, it, expect } from "vitest";
import { GROCERY_CATEGORY_ORDER } from "../categoryMap";
import { formatForClipboard } from "../groceryExport";
import type { GroceryListItem } from "../types";

function makeItem(
  overrides: Partial<GroceryListItem> & { name: string },
): GroceryListItem {
  return {
    id: Math.random().toString(),
    householdId: "hh-1",
    groceryListId: "list-1",
    quantity: null,
    unit: null,
    recipeQuantity: null,
    recipeUnit: null,
    plusSome: false,
    matchKey: null,
    category: "other",
    store: "trader-joes",
    checked: false,
    dismissed: false,
    recipeIds: [],
    isManual: false,
    sortOrder: 0,
    ...overrides,
  };
}

describe("formatForClipboard", () => {
  it("groups TJ's items by display category in order", () => {
    const items = [
      makeItem({ name: "Rice", category: "grain" }),
      makeItem({ name: "Chicken breast", category: "meat", quantity: 2, unit: null }),
      makeItem({ name: "Bell peppers", category: "produce", quantity: 2, unit: null }),
      makeItem({ name: "Garlic", category: "produce" }),
      makeItem({ name: "Almond milk", category: "dairy" }),
    ];

    const result = formatForClipboard(items, GROCERY_CATEGORY_ORDER);

    expect(result).toBe(
      `Protein\n- [ ] Chicken breast x2\n\nProduce\n- [ ] Bell peppers x2\n- [ ] Garlic\n\nDairy\n- [ ] Almond milk\n\nPantry\n- [ ] Rice`,
    );
  });

  it("puts non-TJ's items in separate store sections at the bottom", () => {
    const items = [
      makeItem({ name: "Chicken", category: "meat" }),
      makeItem({ name: "Rice cakes", category: "other", store: "target" }),
      makeItem({ name: "Gochujang", category: "condiment", store: "hmart" }),
    ];

    const result = formatForClipboard(items, GROCERY_CATEGORY_ORDER);

    expect(result).toContain("Protein\n- [ ] Chicken");
    expect(result).toContain("Target\n- [ ] Rice cakes");
    expect(result).toContain("H Mart\n- [ ] Gochujang");

    // Verify order: TJ's categories first, then Target, then H Mart
    const proteinIdx = result.indexOf("Protein");
    const targetIdx = result.indexOf("Target");
    const hmartIdx = result.indexOf("H Mart");
    expect(proteinIdx).toBeLessThan(targetIdx);
    expect(targetIdx).toBeLessThan(hmartIdx);
  });

  it("follows the household's section order, and the order of items on screen", () => {
    const items = [
      makeItem({ name: "Peas", category: "frozen", sortOrder: 2 }),
      makeItem({ name: "Kale", category: "produce" }),
      makeItem({ name: "Berries", category: "frozen", sortOrder: 1 }),
    ];
    expect(formatForClipboard(items, ["Frozen", "Other", "Produce", "Protein", "Dairy", "Pantry"])).toBe(
      "Frozen\n- [ ] Berries\n- [ ] Peas\n\nProduce\n- [ ] Kale",
    );
  });

  it("excludes checked items", () => {
    const items = [
      makeItem({ name: "Chicken", category: "meat", checked: false }),
      makeItem({ name: "Rice", category: "grain", checked: true }),
    ];

    const result = formatForClipboard(items, GROCERY_CATEGORY_ORDER);

    expect(result).toContain("Chicken");
    expect(result).not.toContain("Rice");
  });

  it("returns message when all items checked", () => {
    const items = [
      makeItem({ name: "Chicken", category: "meat", checked: true }),
    ];

    expect(formatForClipboard(items, GROCERY_CATEGORY_ORDER)).toBe("All items checked off!");
  });

  it("formats quantities correctly", () => {
    const items = [
      makeItem({ name: "Butter", category: "dairy", quantity: 1, unit: "tbsp" }),
      makeItem({ name: "Milk", category: "dairy", quantity: 2, unit: "cup" }),
      makeItem({ name: "Eggs", category: "dairy", quantity: 12, unit: null }),
      makeItem({ name: "Salt", category: "spice", quantity: null, unit: null }),
      makeItem({ name: "Yogurt", category: "dairy", quantity: 1, unit: null }),
    ];

    const result = formatForClipboard(items, GROCERY_CATEGORY_ORDER);

    expect(result).toContain("- [ ] Butter 1 tbsp");
    expect(result).toContain("- [ ] Milk 2 cup");
    expect(result).toContain("- [ ] Eggs x12");
    expect(result).toContain("- [ ] Salt");
    expect(result).toContain("- [ ] Yogurt"); // quantity 1, no unit = no suffix
  });

  it("includes every non-TJ store section (Costco regression)", () => {
    const items = [
      makeItem({ name: "Rotisserie chicken", store: "costco", category: "meat" }),
      makeItem({ name: "Rice cakes", store: "target", category: "grain" }),
      makeItem({ name: "Kimchi", store: "hmart", category: "condiment" }),
      makeItem({ name: "Salmon", store: "whole-foods", category: "seafood" }),
      makeItem({ name: "Batteries", store: "other", category: "other" }),
    ];

    const result = formatForClipboard(items, GROCERY_CATEGORY_ORDER);

    expect(result).toContain("Costco");
    expect(result).toContain("- [ ] Rotisserie chicken");
    expect(result).toContain("Target");
    expect(result).toContain("H Mart");
    expect(result).toContain("Whole Foods");
    expect(result).toContain("Other");
  });

  it("copies what the list shows: totals, fractions and + some", () => {
    const result = formatForClipboard([
      makeItem({ name: "Eggs", quantity: 12, recipeQuantity: 3, isManual: true }),
      makeItem({ name: "Rice", quantity: 0.333, unit: "cup" }),
      makeItem({ name: "Salt", quantity: 1, unit: "tsp", plusSome: true }),
      makeItem({ name: "Pesto", unit: "jar" }),
    ], GROCERY_CATEGORY_ORDER);
    expect(result).toContain("- [ ] Eggs x15");
    expect(result).toContain("- [ ] Rice 1/3 cup");
    expect(result).toContain("- [ ] Salt 1 tsp + some");
    expect(result).toContain("- [ ] Pesto (jar)");
  });

  it("handles empty list", () => {
    expect(formatForClipboard([], GROCERY_CATEGORY_ORDER)).toBe("All items checked off!");
  });
});

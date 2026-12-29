import { describe, expect, it } from "vitest";
import { findStapleListItem, indexStaples, stapleForItem, validatePinnedItemUpdate } from "../weeklyStaples";
import { toGroceryDisplayCategory } from "../categoryMap";
import type { GroceryListItem } from "../types";

function item(name: string, over: Partial<GroceryListItem> = {}): GroceryListItem {
  return {
    id: name, householdId: "h", groceryListId: "l", name, quantity: null, unit: null,
    recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null,
    category: "produce", store: "trader-joes", checked: false, dismissed: false,
    recipeIds: [], isManual: true, sortOrder: 0, ...over,
  };
}

describe("findStapleListItem", () => {
  it("prefers the item someone added over a recipe's row of the same name", () => {
    const items = [item("Spinach", { id: "recipe", isManual: false }), item("spinach", { id: "own" })];
    expect(findStapleListItem(items, { name: "Spinach" })?.id).toBe("own");
    expect(findStapleListItem(items.slice(0, 1), { name: "Spinach" })?.id).toBe("recipe");
  });

  it("matches the staple's copy on the list regardless of case and qualifiers", () => {
    const items = [item("Bananas"), item("Greek yogurt")];
    expect(findStapleListItem(items, { name: "greek yogurt" })?.id).toBe("Greek yogurt");
    expect(findStapleListItem(items, { name: "Organic Bananas" })?.id).toBe("Bananas");
    expect(findStapleListItem(items, { name: "milk" })).toBeUndefined();
  });

  it("finds the staple a list row came from", () => {
    const index = indexStaples([{ name: "Yogurt", id: "pin1" }]);
    expect(stapleForItem(index, item("yogurt"))?.id).toBe("pin1");
    expect(stapleForItem(index, item("Milk"))).toBeUndefined();
  });
});

describe("validatePinnedItemUpdate", () => {
  it("normalizes category casing to the canonical display key", () => {
    expect(toGroceryDisplayCategory("dairy")).toBe("Dairy");
    expect(toGroceryDisplayCategory("PRODUCE")).toBe("Produce");
    expect(toGroceryDisplayCategory("meat")).toBeNull();
    expect(validatePinnedItemUpdate({ category: "dairy" })).toEqual({ ok: true, updates: { category: "Dairy" } });
  });

  it("accepts a full edit and trims text", () => {
    expect(validatePinnedItemUpdate({ name: " Yogurt ", category: "Dairy", store: "target", quantity: 2, unit: " tubs " })).toEqual({
      ok: true,
      updates: { name: "Yogurt", category: "Dairy", store: "target", quantity: 2, unit: "tubs" },
    });
  });

  it("rejects bad values instead of coercing", () => {
    expect(validatePinnedItemUpdate({ name: "  " }).ok).toBe(false);
    expect(validatePinnedItemUpdate({ store: "amazon" }).ok).toBe(false);
    expect(validatePinnedItemUpdate({ quantity: -1 }).ok).toBe(false);
    expect(validatePinnedItemUpdate({ quantity: "2" }).ok).toBe(false);
    expect(validatePinnedItemUpdate({}).ok).toBe(false);
    expect(validatePinnedItemUpdate(null).ok).toBe(false);
  });

  it("allows clearing quantity and unit", () => {
    expect(validatePinnedItemUpdate({ quantity: null, unit: "" })).toEqual({ ok: true, updates: { quantity: null, unit: null } });
  });
});

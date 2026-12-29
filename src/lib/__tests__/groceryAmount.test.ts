import { describe, expect, it } from "vitest";
import { formatItemAmount } from "../groceryAmount";

const amount = (
  quantity: number | null, unit: string | null,
  recipeQuantity: number | null = null, recipeUnit: string | null = null, plusSome = false,
) => formatItemAmount({ quantity, unit, recipeQuantity, recipeUnit, plusSome });

describe("formatItemAmount", () => {
  it.each([
    [amount(null, null), ""],
    [amount(null, "jar"), "jar"],
    [amount(2, null), "x2"],
    [amount(0.333, "cup"), "1/3 cup"],
    [amount(1.5, "lb"), "1 1/2 lb"],
    [amount(1, "tsp", null, null, true), "1 tsp + some"],
  ])("shows a plain amount: %s", (shown, expected) => expect(shown).toBe(expected));

  it("adds what recipes need to the item's own amount", () => {
    expect(amount(12, null, 3, null)).toBe("x15");
    expect(amount(1, "cup", 4, "tbsp")).toBe("1 1/4 cup");
    expect(amount(1, "lbs", 8, "oz")).toBe("1 1/2 lb");
    expect(amount(0.1, "cup", 0.2, "cup")).toBe("0.3 cup");
    expect(amount(12, null, 3, null, true)).toBe("x15 + some");
  });

  it("shows only the recipes' amount for an item without its own", () => {
    expect(amount(null, null, 2, "cup")).toBe("2 cup");
  });

  it("never adds what can't be added", () => {
    expect(amount(1, "bag", 200, "g")).toBe("1 bag + 200 g");
    expect(amount(2, null, 1, "cup")).toBe("x2 + 1 cup");
  });
});

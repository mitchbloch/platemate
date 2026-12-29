// What a grocery item's amount says. Client-safe.
import { measureOf, normalizeUnit, sumConvertibleQuantities } from "./ingredientMerge";
import { formatAmount } from "./quantity";
import type { GroceryListItem } from "./types";

type AmountFields = Pick<GroceryListItem, "quantity" | "unit" | "recipeQuantity" | "recipeUnit" | "plusSome">;

function amountText(quantity: number | null, unit: string | null): string {
  if (quantity === null) return unit ?? "";
  return unit === null ? `x${formatAmount(quantity)}` : `${formatAmount(quantity)} ${unit}`;
}

/** Two amounts added up, or null when their units can't be. */
function addAmounts(
  a: { quantity: number; unit: string | null },
  b: { quantity: number; unit: string | null },
): { quantity: number; unit: string | null } | null {
  if (measureOf(a.unit) !== measureOf(b.unit)) return null;
  const [unitA, unitB] = [normalizeUnit(a.unit), normalizeUnit(b.unit)];
  if (unitA === null || unitB === null || unitA === unitB) {
    return { quantity: Math.round((a.quantity + b.quantity) * 100) / 100, unit: unitA };
  }
  return sumConvertibleQuantities({ quantity: a.quantity, unit: unitA }, { quantity: b.quantity, unit: unitB });
}

/** The whole amount to buy, own and from recipes: "x15", "1 1/2 cup",
 *  "1 tsp + some", or "" when nobody gave one. */
export function formatItemAmount({ quantity, unit, recipeQuantity, recipeUnit, plusSome }: AmountFields): string {
  const some = (text: string) => (plusSome ? `${text} + some` : text);
  if (recipeQuantity === null) return quantity === null ? amountText(null, unit) : some(amountText(quantity, unit));

  const fromRecipes = amountText(recipeQuantity, recipeUnit);
  if (quantity === null) return some(fromRecipes);
  const total = addAmounts({ quantity, unit }, { quantity: recipeQuantity, unit: recipeUnit });
  // Only when someone changed their own unit since the last update
  if (!total) return some(`${amountText(quantity, unit)} + ${fromRecipes}`);
  return some(amountText(total.quantity, total.unit));
}

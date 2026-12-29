import type { GroceryListItem, IngredientCategory, StoreName } from "./types";

/** Database row or Realtime payload → GroceryListItem. Client-safe. */
export function rowToGroceryListItem(row: Record<string, unknown>): GroceryListItem {
  return {
    id: row.id as string,
    householdId: row.household_id as string,
    groceryListId: row.grocery_list_id as string,
    name: row.name as string,
    quantity: row.quantity as number | null,
    unit: row.unit as string | null,
    recipeQuantity: (row.recipe_quantity as number | null) ?? null,
    recipeUnit: (row.recipe_unit as string | null) ?? null,
    plusSome: row.plus_some === true,
    category: row.category as IngredientCategory,
    store: row.store as StoreName,
    checked: row.checked as boolean,
    dismissed: row.dismissed as boolean,
    recipeIds: row.recipe_ids as string[],
    isManual: row.is_manual as boolean,
    matchKey: (row.match_key as string | null) ?? null,
    sortOrder: (row.sort_order as number) ?? 0,
  };
}

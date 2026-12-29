// Bringing a grocery list up to date with the plan: decides what to change,
// without touching the database. Rows that still apply are kept, so ticks,
// stores, names and order survive.
import { categoryToDb } from "./categoryMap";
import { isSameItem, measureOf } from "./ingredientMerge";
import type { GroceryListItem, IngredientCategory, MergedIngredient, PinnedGroceryItem, StoreName } from "./types";

/** Columns of grocery_list_items that an update may write. */
export interface RowChange {
  quantity?: number | null;
  unit?: string | null;
  recipe_quantity?: number | null;
  recipe_unit?: string | null;
  plus_some?: boolean;
  recipe_ids?: string[];
  match_key?: string;
}

export interface NewRow {
  name: string;
  quantity: number | null;
  unit: string | null;
  plus_some: boolean;
  category: IngredientCategory;
  store: StoreName;
  checked: false;
  dismissed: boolean;
  recipe_ids: string[];
  is_manual: false;
  match_key: string;
  sort_order: number;
}

export interface ListChanges {
  updates: { id: string; change: RowChange }[];
  inserts: NewRow[];
  deletes: string[];
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Whether a recipe's amount can be added to an item someone put on the list. */
function canAddTo(row: GroceryListItem, item: MergedIngredient): boolean {
  if (item.quantity === null) return true;
  if (row.quantity === null && row.unit === null) return true;
  return measureOf(row.unit) === measureOf(item.unit);
}

/**
 * Before migration 024, recipes were added into a staple's own amount. For a
 * list last built then, put its staples back to the amount set for them.
 */
export function restoreStapleAmounts(
  existing: GroceryListItem[],
  staples: Pick<PinnedGroceryItem, "name" | "quantity" | "unit">[],
): ListChanges["updates"] {
  return existing.flatMap((row) => {
    if (!row.isManual || row.recipeIds.length === 0) return [];
    const staple = staples.find((s) => s.name === row.name);
    if (!staple || (staple.quantity === row.quantity && staple.unit === row.unit)) return [];
    return [{ id: row.id, change: { quantity: staple.quantity, unit: staple.unit } }];
  });
}

export function planRegenerate(
  existing: GroceryListItem[],
  recipeItems: MergedIngredient[],
  pantryNames: string[],
): ListChanges {
  const manual = existing.filter((row) => row.isManual);
  const derived = existing.filter((row) => !row.isManual);

  // ── Which row stands for which ingredient ──

  const addedTo = new Map<string, MergedIngredient>(); // by manual row ID
  const ownRow: MergedIngredient[] = [];
  for (const item of recipeItems) {
    const row = manual.find((m) => !addedTo.has(m.id) && isSameItem(m.name, item.name) && canAddTo(m, item));
    if (row) addedTo.set(row.id, item);
    else ownRow.push(item);
  }

  const unclaimed = new Set(derived);
  const rowFor = new Map<MergedIngredient, GroceryListItem>();
  const claim = (matches: (row: GroceryListItem, item: MergedIngredient) => boolean) => {
    for (const item of ownRow) {
      if (rowFor.has(item)) continue;
      const row = [...unclaimed].find((r) => matches(r, item));
      if (!row) continue;
      rowFor.set(item, row);
      unclaimed.delete(row);
    }
  };
  claim((row, item) => row.matchKey === item.matchKey);
  // Rows from before match_key, recognised by what they say
  claim((row, item) => row.matchKey === null && isSameItem(row.name, item.name) && measureOf(row.unit) === measureOf(item.unit));
  // The same ingredient, now measured another way: "Salt" became "Salt 1 tsp"
  claim((row, item) => (row.matchKey === null ? isSameItem(row.name, item.name) : row.matchKey.startsWith(`${item.name}|`)));

  // ── Changes ──

  const updates: ListChanges["updates"] = [];
  for (const row of manual) {
    const item = addedTo.get(row.id);
    const recipeQuantity = item?.quantity ?? null;
    const recipeUnit = recipeQuantity === null ? null : item!.unit;
    const plusSome = item?.plusSome ?? false;
    const recipeIds = item?.recipeIds ?? [];
    if (row.recipeQuantity === recipeQuantity && row.recipeUnit === recipeUnit && row.plusSome === plusSome && sameIds(row.recipeIds, recipeIds)) continue;
    updates.push({
      id: row.id,
      change: { recipe_quantity: recipeQuantity, recipe_unit: recipeUnit, plus_some: plusSome, recipe_ids: recipeIds },
    });
  }
  for (const [item, row] of rowFor) {
    const { quantity, unit, plusSome, recipeIds, matchKey } = item;
    if (row.quantity === quantity && row.unit === unit && row.plusSome === plusSome && row.matchKey === matchKey && sameIds(row.recipeIds, recipeIds)) continue;
    updates.push({ id: row.id, change: { quantity, unit, plus_some: plusSome, recipe_ids: recipeIds, match_key: matchKey } });
  }

  // New rows go at the end of their section
  const lastInSection = new Map<string, number>();
  for (const row of existing) {
    if (unclaimed.has(row)) continue;
    const section = `${row.store}|${row.category}`;
    lastInSection.set(section, Math.max(lastInSection.get(section) ?? 0, row.sortOrder));
  }
  const inserts = ownRow.filter((item) => !rowFor.has(item)).map((item): NewRow => {
    const category = categoryToDb(item.category);
    const section = `${item.store}|${category}`;
    const sortOrder = (lastInSection.get(section) ?? 0) + 1000;
    lastInSection.set(section, sortOrder);
    return {
      name: item.displayName,
      quantity: item.quantity,
      unit: item.unit,
      plus_some: item.plusSome,
      category,
      store: item.store,
      checked: false,
      // Only when it first appears, so putting it back on the list sticks
      dismissed: pantryNames.some((name) => isSameItem(name, item.name)),
      recipe_ids: item.recipeIds,
      is_manual: false,
      match_key: item.matchKey,
      sort_order: sortOrder,
    };
  });

  return { updates, inserts, deletes: [...unclaimed].map((row) => row.id) };
}

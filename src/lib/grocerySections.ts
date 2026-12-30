// The sections of a grocery list, in the order a household walks its store
import { GROCERY_CATEGORY_ORDER, INGREDIENT_TO_GROCERY_CATEGORY, toGroceryDisplayCategory } from "./categoryMap";
import { NON_TJ_STORES, type GroceryCategory, type GroceryDisplayCategory, type GroceryListItem, type IngredientCategory, type StoreName } from "./types";

export function sectionOf(category: IngredientCategory): GroceryDisplayCategory {
  return INGREDIENT_TO_GROCERY_CATEGORY[category] ?? "Other";
}

/** The household's order, from what is stored for it. Every section appears
 *  once: names that aren't sections are ignored, and a section missing from
 *  the stored order goes just before Other. */
export function sectionOrder(stored: unknown): GroceryDisplayCategory[] {
  const names = Array.isArray(stored) ? stored.map((s) => toGroceryDisplayCategory(String(s?.name ?? ""))) : [];
  const order = [...new Set(names.filter((name) => name !== null))];
  for (const section of GROCERY_CATEGORY_ORDER) {
    if (order.includes(section)) continue;
    const other = order.indexOf("Other");
    order.splice(other === -1 ? order.length : other, 0, section);
  }
  return order;
}

/** An order as `households.grocery_categories` stores it. */
export function toStoredSections(order: GroceryDisplayCategory[]): GroceryCategory[] {
  const types = Object.keys(INGREDIENT_TO_GROCERY_CATEGORY) as IngredientCategory[];
  return order.map((name) => ({ name, ingredientTypes: types.filter((type) => sectionOf(type) === name) }));
}

/** The items as the list shows them: Trader Joe's by section, then one group
 *  per other store. Empty groups are left out. */
export function groupItems(items: GroceryListItem[], order: GroceryDisplayCategory[]): {
  sections: { section: GroceryDisplayCategory; items: GroceryListItem[] }[];
  stores: { store: StoreName; items: GroceryListItem[] }[];
} {
  const sorted = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const tj = sorted.filter((i) => i.store === "trader-joes");
  return {
    sections: order
      .map((section) => ({ section, items: tj.filter((i) => sectionOf(i.category) === section) }))
      .filter((g) => g.items.length > 0),
    stores: NON_TJ_STORES
      .map((store) => ({ store, items: sorted.filter((i) => i.store === store) }))
      .filter((g) => g.items.length > 0),
  };
}

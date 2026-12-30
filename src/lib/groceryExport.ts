import { GROCERY_CATEGORY_LABELS } from "./categoryMap";
import { formatItemAmount } from "./groceryAmount";
import { groupItems } from "./grocerySections";
import { STORE_LABELS, type GroceryDisplayCategory, type GroceryListItem } from "./types";

/** " x2", " 1 1/2 cup", " (jar)" when there is only a unit, "" for a single one */
function amountSuffix(item: GroceryListItem): string {
  const amount = formatItemAmount(item);
  if (!amount || amount === "x1") return "";
  return /^x?\d/.test(amount) ? ` ${amount}` : ` (${amount})`;
}

/**
 * Format grocery list items for clipboard copy, matching the user's
 * Apple Notes format with checkbox items grouped as on screen: sections in the
 * household's order, then the other stores.
 *
 * Output:
 *   Protein
 *   - [ ] Ground turkey
 *   - [ ] Chicken breast x2
 *
 *   Produce
 *   - [ ] Bell peppers x2
 *   ...
 *
 *   Target
 *   - [ ] Rice cakes
 */
export function formatForClipboard(items: GroceryListItem[], order: GroceryDisplayCategory[]): string {
  // Only include unchecked items
  const unchecked = items.filter((i) => !i.checked && !i.dismissed);
  if (unchecked.length === 0) return "All items checked off!";

  const { sections, stores } = groupItems(unchecked, order);
  return [
    ...sections.map((g) => ({ label: GROCERY_CATEGORY_LABELS[g.section], items: g.items })),
    ...stores.map((g) => ({ label: STORE_LABELS[g.store], items: g.items })),
  ]
    .map(({ label, items }) => [label, ...items.map((i) => `- [ ] ${i.name}${amountSuffix(i)}`)].join("\n"))
    .join("\n\n");
}

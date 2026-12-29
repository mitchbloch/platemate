import { useEffect, useState } from "react";
import type { GroceryListItem } from "@/lib/types";

export const SETTLE_MS = 1500;

/**
 * IDs of the items to show as checked off, following the real ticks once they
 * have been quiet for a moment. Rows that moved at once would slide the next
 * item under a finger that is still tapping.
 */
export function useSettledChecks(listId: string | null, items: GroceryListItem[]): Set<string> {
  const checked = items.filter((i) => i.checked).map((i) => i.id).sort().join(" ");
  const [settled, setSettled] = useState({ listId, checked });
  // A list that was just opened starts out settled
  if (settled.listId !== listId) setSettled({ listId, checked });

  useEffect(() => {
    const timer = setTimeout(
      () => setSettled((prev) => (prev.listId === listId && prev.checked === checked ? prev : { listId, checked })),
      SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [listId, checked]);

  return new Set(settled.checked.split(" "));
}

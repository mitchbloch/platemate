"use client";

import { arrayMove } from "@dnd-kit/sortable";
import { GROCERY_CATEGORY_LABELS } from "@/lib/categoryMap";
import type { GroceryDisplayCategory } from "@/lib/types";
import { SortableGroup, SortableRow } from "./Sortable";

/** Puts the grocery sections in the order the household walks its store. */
export default function SectionOrder({ order, onChange }: {
  order: GroceryDisplayCategory[];
  onChange: (order: GroceryDisplayCategory[]) => void;
}) {
  const indexOf = (id: string) => order.findIndex((section) => section === id);
  return (
    <SortableGroup ids={order} onMove={(from, to) => onChange(arrayMove(order, indexOf(from), indexOf(to)))}>
      {order.map((section) => (
        <SortableRow key={section} id={section} name={GROCERY_CATEGORY_LABELS[section]}>
          <div className="flex min-h-11 items-center rounded-lg border border-border-light bg-surface px-3 text-sm text-text">
            {GROCERY_CATEGORY_LABELS[section]}
          </div>
        </SortableRow>
      ))}
    </SortableGroup>
  );
}

import AppShell from "@/components/AppShell";
import Nav from "@/components/Nav";
import GroceryListView from "@/components/GroceryListView";
import { getDefaultWeek } from "@/lib/defaultWeek";
import { getListPlan, getOrCreateGroceryListByWeek } from "@/lib/groceryList";
import { getPinnedItems, getFrequentItems } from "@/lib/pinnedItems";
import { getPantryItems } from "@/lib/pantryItems";

export const dynamic = "force-dynamic";

export default async function GroceryPage() {
  const { weekStart, currentWeek } = await getDefaultWeek();

  const [groceryData, listPlan, pinnedItems, frequentItems, pantryItems] = await Promise.all([
    getOrCreateGroceryListByWeek(weekStart),
    getListPlan(weekStart),
    getPinnedItems(),
    getFrequentItems(),
    getPantryItems(),
  ]);

  return (
    <AppShell>
      <Nav docked />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <GroceryListView
          initialList={groceryData.list}
          initialItems={groceryData.items}
          initialWeekStart={weekStart}
          currentWeekStart={currentWeek}
          initialListPlan={listPlan}
          initialPantryItems={pantryItems}
          initialPinnedItems={pinnedItems}
          initialFrequentItems={frequentItems}
        />
      </main>
    </AppShell>
  );
}

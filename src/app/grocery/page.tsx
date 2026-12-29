import AppShell from "@/components/AppShell";
import Nav from "@/components/Nav";
import GroceryListView from "@/components/GroceryListView";
import { getDefaultWeek } from "@/lib/defaultWeek";
import { getMealPlanWithRecipes } from "@/lib/mealPlans";
import { getOrCreateGroceryListByWeek } from "@/lib/groceryList";
import { getPinnedItems, getFrequentItems } from "@/lib/pinnedItems";
import { getPantryItems } from "@/lib/pantryItems";

export const dynamic = "force-dynamic";

export default async function GroceryPage() {
  const { weekStart, currentWeek } = await getDefaultWeek();

  const [groceryData, { meals }, pinnedItems, frequentItems, pantryItems] = await Promise.all([
    getOrCreateGroceryListByWeek(weekStart),
    getMealPlanWithRecipes(weekStart),
    getPinnedItems(),
    getFrequentItems(),
    getPantryItems(),
  ]);

  const hasRecipeItems = groceryData.items.some((i) => i.recipeIds.length > 0);

  return (
    <AppShell>
      <Nav docked />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <GroceryListView
          initialList={groceryData.list}
          initialItems={groceryData.items}
          initialWeekStart={weekStart}
          currentWeekStart={currentWeek}
          hasMeals={meals.length > 0}
          hasRecipeItems={hasRecipeItems}
          initialPantryItems={pantryItems}
          initialPinnedItems={pinnedItems}
          initialFrequentItems={frequentItems}
        />
      </main>
    </AppShell>
  );
}

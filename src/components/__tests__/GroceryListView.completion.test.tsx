// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GroceryList, GroceryListItem } from "@/lib/types";

vi.mock("@/hooks/useGroceryRealtime", () => ({
  useGroceryRealtime: () => ({ broadcast: () => {}, trackEdit: (save: () => unknown) => save() }),
}));

import GroceryListView from "../GroceryListView";
import { GROCERY_CATEGORY_ORDER } from "@/lib/categoryMap";

function shopList(id: string, weekStart: string): GroceryList {
  return { id, householdId: "h", weekStart, mealPlanId: null, status: "shop", completedAt: null, builtFrom: null, createdAt: "", updatedAt: "" };
}
function item(id: string, listId: string, name: string, checked: boolean): GroceryListItem {
  return { id, householdId: "h", groceryListId: listId, name, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null, category: "produce", store: "trader-joes", checked, dismissed: false, recipeIds: [], isManual: true, sortOrder: 1000 };
}

function renderShopMode() {
  return render(
    <GroceryListView householdId="h" initialSectionOrder={GROCERY_CATEGORY_ORDER}
      initialList={shopList("list1", "2026-09-13")}
      initialItems={[item("i1", "list1", "Yogurt", false)]}
      initialWeekStart="2026-09-13" currentWeekStart="2026-09-13"
      initialListPlan={{ builtFrom: null, planned: {}, completed: false }}
      initialPantryItems={[]}
      initialPinnedItems={[]}
      initialFrequentItems={[]}
    />,
  );
}

describe("Shopping completion prompt", () => {
  beforeEach(() => {
    // Every other week comes back in shop mode with everything already checked
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const week = /grocery-lists\?week=(.+)$/.exec(url)?.[1];
      if (week) {
        return new Response(JSON.stringify({
          list: shopList(`list-${week}`, week),
          items: [item("n1", `list-${week}`, "Milk", true)],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true, meals: [] }), { status: 200 });
    }));
  });

  it("appears once the last item is checked off", async () => {
    const user = userEvent.setup();
    renderShopMode();
    expect(screen.queryByRole("button", { name: "Go Back" })).not.toBeInTheDocument();
    await user.click(screen.getByText("Yogurt"));
    expect(await screen.findByRole("button", { name: "Go Back" })).toBeInTheDocument();
  });

  it("closes on week change and stays closed for a week that loads fully checked", async () => {
    const user = userEvent.setup();
    renderShopMode();
    await user.click(screen.getByText("Yogurt"));
    await screen.findByRole("button", { name: "Go Back" });

    await user.click(screen.getByRole("button", { name: /^Next/ }));

    await waitFor(() => expect(screen.getByText("Milk")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Go Back" })).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ListPlan } from "@/lib/listPlan";
import type { GroceryList, GroceryListItem } from "@/lib/types";

vi.mock("@/hooks/useGroceryRealtime", () => ({
  useGroceryRealtime: () => ({ broadcast: () => {}, trackEdit: (save: () => unknown) => save() }),
}));

import GroceryListView from "../GroceryListView";
import { GROCERY_CATEGORY_ORDER } from "@/lib/categoryMap";

const WEEK = "2026-09-13";
const list = (over: Partial<GroceryList> = {}): GroceryList => ({
  id: "list1", householdId: "h", weekStart: WEEK, mealPlanId: null, status: "edit", completedAt: null, builtFrom: { soup: null }, createdAt: "", updatedAt: "", ...over,
});
const item = (id: string, name: string, over: Partial<GroceryListItem> = {}): GroceryListItem => ({
  id, householdId: "h", groceryListId: "list1", name, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null,
  category: "produce", store: "trader-joes", checked: false, dismissed: false, recipeIds: [], isManual: false, sortOrder: 1000, ...over,
});

let listPlan: ListPlan;
let updated: { list: GroceryList; items: GroceryListItem[] };
let updates: number;
const banner = () => screen.queryByText(/Your plan changed since this list was built/);
const updateButton = () => screen.queryByRole("button", { name: "Update list" });

async function open(items: GroceryListItem[], over: Partial<GroceryList> = {}) {
  render(
    <GroceryListView householdId="h" initialSectionOrder={GROCERY_CATEGORY_ORDER} initialList={list(over)} initialItems={items} initialWeekStart={WEEK} currentWeekStart={WEEK} initialListPlan={listPlan}
      initialPantryItems={[]} initialPinnedItems={[]} initialFrequentItems={[]} />,
  );
  await act(async () => {}); // the first check of the plan
}

beforeEach(() => {
  updates = 0;
  listPlan = { builtFrom: { soup: null }, planned: { soup: null }, completed: false };
  updated = { list: list({ builtFrom: { soup: null, stew: null } }), items: [item("o", "Onion")] };
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/grocery-lists/plan")) return new Response(JSON.stringify(listPlan));
    if (init?.method === "POST") {
      updates++;
      listPlan = { ...listPlan, builtFrom: listPlan.planned };
      return new Response(JSON.stringify({ ...updated, pantryDismissedNames: [] }));
    }
    return new Response("{}");
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("updating the list from the plan", () => {
  it("is offered when a meal was added, and no longer once updated", async () => {
    listPlan.planned = { soup: null, stew: null };
    await open([item("o", "Onion")]);
    expect(banner()).toBeInTheDocument();
    updated.items = [item("o", "Onion"), item("c", "Carrot", { quantity: 3 })];
    await userEvent.click(updateButton()!);
    expect(await screen.findByText("Carrot")).toBeInTheDocument();
    expect(banner()).toBeNull();
  });

  it("is offered when all meals were removed", async () => {
    listPlan.planned = {};
    await open([item("o", "Onion")]);
    expect(banner()).toBeInTheDocument();
    updated = { list: list({ builtFrom: {} }), items: [] };
    await userEvent.click(updateButton()!);
    await waitFor(() => expect(screen.queryByText("Onion")).toBeNull());
    expect(banner()).toBeNull();
    expect(updateButton()).toBeNull();
  });

  it("appears when the plan changes on the other phone", async () => {
    await open([item("o", "Onion")]);
    expect(banner()).toBeNull();
    listPlan.planned = { soup: 4 };
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(banner()).toBeInTheDocument());
  });

  it("asks first while shopping, and stays in the store view", async () => {
    listPlan.planned = { stew: null };
    await open([item("o", "Onion")], { status: "shop" });
    vi.mocked(confirm).mockReturnValueOnce(false);
    await userEvent.click(updateButton()!);
    expect(updates).toBe(0);
    await userEvent.click(updateButton()!);
    await waitFor(() => expect(banner()).toBeNull());
    expect(updates).toBe(1);
    expect(screen.getByRole("button", { name: "Copy to Notes" })).toBeInTheDocument();
  });

  it("points out ticked items that now need another amount", async () => {
    listPlan.planned = { soup: null, stew: null };
    await open([item("o", "Onion", { quantity: 1, checked: true }), item("l", "Leek", { quantity: 1, checked: true }), item("p", "Potato", { quantity: 1 })]);
    updated.items = [item("o", "Onion", { quantity: 3, checked: true }), item("l", "Leek", { quantity: 1, checked: true }), item("p", "Potato", { quantity: 2 })];
    await userEvent.click(updateButton()!);
    expect(await screen.findByText("Onion: x3 (was x1)")).toBeInTheDocument();
    expect(screen.queryByText(/Leek:|Potato:/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Onion: x3 (was x1)")).toBeNull();
  });

  it("is not offered for a finished week", async () => {
    listPlan = { ...listPlan, planned: {}, completed: true };
    await open([item("o", "Onion")], { status: "completed" });
    expect(banner()).toBeNull();
  });
});

it("shows a staple's total, but edits only its own amount", async () => {
  await open([item("e", "Eggs", { isManual: true, quantity: 12, recipeQuantity: 3, recipeIds: ["soup"] })]);
  expect(screen.getByText("x15")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Actions for Eggs" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit item" }));
  expect(screen.getByPlaceholderText("Qty")).toHaveValue(12);
  expect(screen.getByText("Your own amount. Recipes add x3.")).toBeInTheDocument();
});

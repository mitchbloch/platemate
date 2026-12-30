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

const WEEK = "2026-09-13";
function list(status: GroceryList["status"]): GroceryList {
  return { id: "list1", householdId: "h", weekStart: WEEK, mealPlanId: null, status, completedAt: null, builtFrom: null, createdAt: "", updatedAt: "" };
}
function item(id: string, name: string): GroceryListItem {
  return { id, householdId: "h", groceryListId: "list1", name, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null, category: "produce", store: "trader-joes", checked: false, dismissed: false, recipeIds: [], isManual: true, sortOrder: 1000 };
}
function renderView(status: GroceryList["status"], items: GroceryListItem[]) {
  return render(
    <GroceryListView householdId="h" initialSectionOrder={GROCERY_CATEGORY_ORDER} initialList={list(status)} initialItems={items} initialWeekStart={WEEK} currentWeekStart={WEEK} initialListPlan={{ builtFrom: null, planned: {}, completed: false }}
      initialPantryItems={[]} initialPinnedItems={[]} initialFrequentItems={[]} />,
  );
}

let status: number | "offline";
let patches: unknown[];

describe("Grocery list on a bad connection", () => {
  beforeEach(() => {
    status = 200;
    patches = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") patches.push(JSON.parse(init.body as string));
      if (status === "offline") throw new TypeError("Load failed");
      return new Response(JSON.stringify(status === 200 ? { success: true } : { error: "no" }), { status });
    }));
  });

  it("keeps a failed check, says so, and saves it on retry", async () => {
    const user = userEvent.setup();
    status = "offline";
    renderView("shop", [item("s1", "Yogurt"), item("s2", "Milk")]);
    await user.click(screen.getByText("Yogurt"));
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(await screen.findByText("1 change waiting to sync", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();

    status = 200;
    await waitFor(() => expect(screen.queryByText(/waiting to sync/)).not.toBeInTheDocument(), { timeout: 5000 });
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(patches.at(-1)).toEqual({ itemId: "s1", checked: true });
  }, 10_000);

  it("undoes a check the server refuses, with a message", async () => {
    const user = userEvent.setup();
    status = 400;
    renderView("shop", [item("r1", "Yogurt"), item("r2", "Milk")]);
    await user.click(screen.getByText("Yogurt"));
    expect(await screen.findByText("Couldn't save that change")).toBeInTheDocument();
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
  });

  it("keeps the current list when another week can't be loaded", async () => {
    const user = userEvent.setup();
    status = "offline";
    renderView("edit", [item("w1", "Yogurt")]);
    await user.click(screen.getByRole("button", { name: /^Next/ }));
    expect(await screen.findByText(/Couldn't load that week/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Week of Sep 13");
    expect(screen.getByText("Yogurt")).toBeInTheDocument();
  });

  it("remembers the week you move to, but not one that failed to load", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const week = url.split("week=")[1];
      if (week === "2026-09-27") throw new TypeError("Load failed");
      return new Response(JSON.stringify({ list: { ...list("edit"), weekStart: week }, items: [], meals: [] }), { status: 200 });
    }));
    renderView("edit", [item("m1", "Yogurt")]);
    await user.click(screen.getByRole("button", { name: /^Next/ }));
    await waitFor(() => expect(screen.queryByText("Loading...")).not.toBeInTheDocument());
    expect(document.cookie).toContain("platemate-week=2026-09-20");
    await user.click(screen.getByRole("button", { name: /^Next/ }));
    await screen.findByText(/Couldn't load that week/);
    expect(document.cookie).toContain("platemate-week=2026-09-20");
  });

  it("stays on the week when completing it couldn't be saved", async () => {
    const user = userEvent.setup();
    status = 500;
    renderView("shop", [{ ...item("d1", "Yogurt"), checked: true }, item("d2", "Milk")]);
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      const saving = init?.body ? JSON.parse(init.body as string) : {};
      return new Response("{}", { status: saving.status === "completed" ? 500 : 200 });
    }));
    await user.click(screen.getByText("Milk"));
    await user.click(await screen.findByRole("button", { name: /complete/i }));
    expect(await screen.findByText("Failed to mark week as complete")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Week of Sep 13");
  });

  it("keeps a completed week completed when reopening couldn't be saved", async () => {
    const user = userEvent.setup();
    renderView("completed", [item("c1", "Yogurt")]);
    status = 500;
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    expect(await screen.findByText("Failed to reopen week")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
  });

  it("closes the keyboard before switching to Shop", async () => {
    const user = userEvent.setup();
    renderView("edit", [item("k1", "Yogurt")]);
    await user.click(screen.getByRole("button", { name: "+ Add item" }));
    const field = screen.getByPlaceholderText("Item name...");
    const blurred = vi.fn();
    field.addEventListener("blur", blurred);
    expect(field).toHaveFocus();
    screen.getByRole("button", { name: "Ready to Shop" }).click(); // like iOS: tapping a button doesn't move focus
    expect(blurred).toHaveBeenCalled();
  });
});

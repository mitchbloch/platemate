// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { GroceryList, GroceryListItem } from "@/lib/types";
import { SETTLE_MS } from "@/hooks/useSettledChecks";

let remote: (update: (prev: GroceryListItem[]) => GroceryListItem[]) => void;
vi.mock("@/hooks/useGroceryRealtime", () => ({
  useGroceryRealtime: ({ setItems }: { setItems: typeof remote }) => {
    remote = setItems;
    return { broadcast: () => {}, trackEdit: (save: () => unknown) => save() };
  },
}));
const wakeLock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useWakeLock", () => ({ useWakeLock: wakeLock }));

import GroceryListView from "../GroceryListView";
import { GROCERY_CATEGORY_ORDER } from "@/lib/categoryMap";

const WEEK = "2026-09-13";
const list = (over: Partial<GroceryList> = {}): GroceryList => ({
  id: "list1", householdId: "h", weekStart: WEEK, mealPlanId: null, status: "shop", completedAt: null, builtFrom: null, createdAt: "", updatedAt: "", ...over,
});
// The save queue outlives a test, so every test has its own item ids
let run = 0;
const item = (name: string, over: Partial<GroceryListItem> = {}): GroceryListItem => ({
  id: `${name}-${run}`, householdId: "h", groceryListId: "list1", name, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null,
  category: "produce", store: "trader-joes", checked: false, dismissed: false, recipeIds: [], isManual: true, sortOrder: 1000, ...over,
});

const box = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) });
const done = () => screen.queryAllByText(/^Checked \(/).map((el) => el.textContent!.replace("▸", ""));
const isDone = (name: string) => box(name).closest("details") !== null;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

let addStatus: number;
let posts: unknown[];
let answerAdd: Promise<void>;

function open(items: GroceryListItem[], over: Partial<GroceryList> = {}) {
  return render(
    <GroceryListView householdId="h" initialSectionOrder={GROCERY_CATEGORY_ORDER} initialList={list(over)} initialItems={items} initialWeekStart={WEEK} currentWeekStart={WEEK} initialListPlan={{ builtFrom: null, planned: {}, completed: false }}
      initialPantryItems={[]} initialPinnedItems={[]} initialFrequentItems={[]} />,
  );
}

beforeEach(() => {
  run++;
  vi.useFakeTimers();
  wakeLock.mockClear();
  addStatus = 201;
  posts = [];
  answerAdd = Promise.resolve();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(init.body as string);
      posts.push(body);
      await answerAdd;
      return new Response(JSON.stringify(addStatus === 201 ? item(body.name, { category: "other" }) : { error: "no" }), { status: addStatus });
    }
    if (url.includes("?week=") && !url.includes("/plan")) {
      return new Response(JSON.stringify({ list: list({ id: "list2", weekStart: "2026-09-20" }), items: [item("Leek", { groceryListId: "list2", checked: true }), item("Kale", { groceryListId: "list2" })] }));
    }
    return new Response("{}");
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ticked items while shopping", () => {
  it("stay put for a moment, then collapse at the end of their section", async () => {
    open([item("Onion"), item("Spinach", { sortOrder: 2000 }), item("Rice", { category: "grain" })]);
    fireEvent.click(box("Onion"));
    expect(box("Onion")).toBeChecked();
    expect(isDone("Onion")).toBe(false);
    await wait(SETTLE_MS);
    expect(isDone("Onion")).toBe(true);
    expect(box("Onion")).not.toBeVisible();
    expect(done()).toEqual(["Checked (1)"]);
    expect(isDone("Spinach")).toBe(false);
  });

  it("don't move while someone is still ticking", async () => {
    open([item("Onion"), item("Spinach"), item("Kale")]);
    fireEvent.click(box("Onion"));
    await wait(SETTLE_MS - 100);
    fireEvent.click(box("Spinach"));
    await wait(SETTLE_MS - 100);
    expect(done()).toEqual([]);
    await wait(100);
    expect(done()).toEqual(["Checked (2)"]);
  });

  it("come back when unticked", async () => {
    open([item("Onion", { checked: true }), item("Spinach")]);
    expect(done()).toEqual(["Checked (1)"]); // already ticked when opened: no wait
    fireEvent.click(screen.getByText("Checked (1)"));
    fireEvent.click(box("Onion"));
    expect(box("Onion")).not.toBeChecked();
    await wait(SETTLE_MS);
    expect(isDone("Onion")).toBe(false);
    expect(done()).toEqual([]);
  });

  it("follow ticks made on the other phone", async () => {
    open([item("Onion"), item("Spinach")]);
    act(() => remote((prev) => prev.map((i) => ({ ...i, checked: i.name === "Onion" }))));
    await wait(SETTLE_MS);
    expect(isDone("Onion")).toBe(true);
  });

  it("are collapsed at once in another week", async () => {
    open([item("Onion")]);
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    await wait(0);
    expect(isDone("Leek")).toBe(true);
    expect(isDone("Kale")).toBe(false);
  });

  it("stay in place in Edit mode", () => {
    open([item("Onion", { checked: true })], { status: "edit" });
    expect(screen.getByText("Onion")).toBeVisible();
    expect(done()).toEqual([]);
  });
});

describe("the bar at the bottom", () => {
  const field = () => screen.getByRole("textbox", { name: "Add an item" });
  const add = (name: string) => {
    fireEvent.change(field(), { target: { value: name } });
    fireEvent.submit(field().closest("form")!);
  };

  it("counts, and replaces the summary at the top", () => {
    open([item("Onion", { checked: true }), item("Spinach"), item("Salt", { dismissed: true })]);
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.queryByText(/excluded/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Edit" }));
    expect(screen.queryByText("1 of 2")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Add an item" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ready to Shop" })).toBeInTheDocument();
  });

  it("adds an item by name and is ready for the next", async () => {
    open([item("Onion")]);
    add("  Birthday candles ");
    await wait(0);
    expect(posts).toEqual([{ name: "Birthday candles", category: "Other", store: "trader-joes" }]);
    expect(box("Birthday candles")).toBeVisible();
    expect(field()).toHaveValue("");
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
  });

  it("keeps the name when adding fails", async () => {
    open([item("Onion")]);
    addStatus = 500;
    add("Milk");
    await wait(0);
    expect(screen.getByText(`Couldn't add "Milk"`)).toBeInTheDocument();
    expect(field()).toHaveValue("Milk");
    addStatus = 201;
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await wait(0);
    expect(box("Milk")).toBeInTheDocument();
  });

  it("sends an item once, and nothing for an empty name", async () => {
    let answer = () => {};
    answerAdd = new Promise((resolve) => (answer = resolve));
    open([item("Onion")]);
    add("   ");
    add("Milk");
    fireEvent.submit(field().closest("form")!);
    await wait(0);
    expect(posts).toHaveLength(1);
    await act(async () => answer());
  });

  it("doesn't put a late item on another week's list", async () => {
    let answer = () => {};
    answerAdd = new Promise((resolve) => (answer = resolve));
    open([item("Onion")]);
    add("Milk");
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    await wait(0);
    await act(async () => answer());
    await wait(0);
    expect(box("Kale")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Milk/ })).toBeNull();
  });
});

it("keeps the screen on only in Shop mode", () => {
  open([item("Onion")]);
  expect(wakeLock).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button", { name: "Back to Edit" }));
  expect(wakeLock).toHaveBeenLastCalledWith(false);
});

it("labels each checkbox with the item and amount, so the whole row ticks it", () => {
  open([item("Onion", { quantity: 3 })]);
  const row = box("Onion").closest("label")!;
  fireEvent.click(within(row).getByText("x3"));
  expect(box("Onion")).toBeChecked();
});

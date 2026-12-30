// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GroceryDisplayCategory, GroceryListItem } from "@/lib/types";

vi.mock("@/hooks/useGroceryRealtime", () => ({
  useGroceryRealtime: () => ({ broadcast: () => {}, trackEdit: (save: () => unknown) => save() }),
}));
import GroceryListView from "../GroceryListView";

const WEEK = "2026-09-13";
const item = (name: string, category: GroceryListItem["category"]): GroceryListItem => ({
  id: name, householdId: "h", groceryListId: "l", name, quantity: null, unit: null, recipeQuantity: null, recipeUnit: null, plusSome: false, matchKey: null,
  category, store: "trader-joes", checked: false, dismissed: false, recipeIds: [], isManual: true, sortOrder: 1000,
});
const items = [item("Chicken", "meat"), item("Kale", "produce"), item("Peas", "frozen")];
const DEFAULT: GroceryDisplayCategory[] = ["Protein", "Produce", "Dairy", "Pantry", "Frozen", "Other"];

let saves: { url: string; order: string[] }[];
let answer: () => Response;
const writeText = vi.fn();

beforeEach(() => {
  saves = [];
  answer = () => Response.json({});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/households/")) return Response.json({});
    saves.push({ url, order: JSON.parse(init!.body as string).groceryCategories.map((c: { name: string }) => c.name) });
    return answer();
  }));
  // jsdom has no layout: rows of a list are 44px high, one below the other
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const rows = this.parentElement?.className === "space-y-1" ? [...this.parentElement.children] : null;
    const [top, height] = rows ? [rows.indexOf(this) * 50, 44] : [0, 1000];
    return { x: 0, y: top, top, left: 0, width: 300, height, right: 300, bottom: top + height, toJSON() {} } as DOMRect;
  });
});
afterEach(() => vi.restoreAllMocks());

function open(order = DEFAULT, status: "edit" | "shop" = "edit") {
  return render(
    <GroceryListView householdId="h1" initialSectionOrder={order}
      initialList={{ id: "l", householdId: "h", weekStart: WEEK, mealPlanId: null, status, completedAt: null, builtFrom: null, createdAt: "", updatedAt: "" }}
      initialItems={items} initialWeekStart={WEEK} currentWeekStart={WEEK} initialListPlan={{ builtFrom: null, planned: {}, completed: false }}
      initialPantryItems={[]} initialPinnedItems={[]} initialFrequentItems={[]} />,
  );
}
const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent).filter((t) => DEFAULT.includes(t as GroceryDisplayCategory));

/** Move a section down one place from the keyboard */
async function moveDown(name: string) {
  const handle = within(screen.getByRole("region", { name: "Section order" })).getByRole("button", { name: `Move ${name}` });
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
  handle.focus();
  fireEvent.keyDown(handle, { code: "Space" });
  await settle();
  fireEvent.keyDown(document, { code: "ArrowDown" });
  await settle();
  fireEvent.keyDown(document, { code: "Space" });
  await settle();
}

describe("section order", () => {
  it("shows the household's order, with Frozen on its own, in Shop mode too", () => {
    open(["Frozen", "Produce", "Protein", "Dairy", "Pantry", "Other"], "shop");
    expect(headings()).toEqual(["Frozen", "Produce", "Protein"]);
    expect(screen.queryByRole("button", { name: "Change section order" })).toBeNull();
  });

  it("changes the order, saves it for the household, and copies in that order", async () => {
    open();
    expect(headings()).toEqual(["Protein", "Produce", "Frozen"]);
    await userEvent.click(screen.getByRole("button", { name: "Change section order" }));
    await moveDown("Protein");
    expect(headings()).toEqual(["Produce", "Protein", "Frozen"]);
    expect(saves).toEqual([{ url: "/api/households/h1/preferences", order: ["Produce", "Protein", "Dairy", "Pantry", "Frozen", "Other"] }]);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: "Ready to Shop" }));
    fireEvent.click(await screen.findByRole("button", { name: /copy/i }));
    expect(writeText.mock.lastCall![0]).toMatch(/^Produce\n- \[ \] Kale\n\nProtein/);
  });

  it("goes back to the saved order and says why when it can't be saved", async () => {
    answer = () => Response.json({ error: "Only household admins can do that" }, { status: 403 });
    open();
    await userEvent.click(screen.getByRole("button", { name: "Change section order" }));
    await moveDown("Protein");
    expect(await screen.findByText("Couldn't save the section order. Only household admins can do that.")).toBeInTheDocument();
    expect(headings()).toEqual(["Protein", "Produce", "Frozen"]);
  });
});

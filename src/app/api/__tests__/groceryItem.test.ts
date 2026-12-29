import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const { updateGroceryListItem } = vi.hoisted(() => ({ updateGroceryListItem: vi.fn() }));
vi.mock("@/lib/groceryList", () => ({ updateGroceryListItem, addGroceryListItem: vi.fn(), deleteGroceryListItem: vi.fn() }));

import { PATCH } from "../grocery-lists/[id]/items/route";

const patch = () => PATCH(new NextRequest("http://x", { method: "PATCH", body: JSON.stringify({ itemId: "i", checked: true }) }));

describe("PATCH grocery item", () => {
  it("does not report a check on a vanished item as saved", async () => {
    updateGroceryListItem.mockResolvedValue(false);
    expect((await patch()).status).toBe(404);
  });
  it("succeeds when the item exists", async () => {
    updateGroceryListItem.mockResolvedValue(true);
    expect((await patch()).status).toBe(200);
  });
});

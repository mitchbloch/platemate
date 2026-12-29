// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Household, HouseholdMember } from "@/lib/types";
import HouseholdSettings from "../HouseholdSettings";

const household: Household = {
  id: "h1",
  name: "Home",
  inviteCode: "ABC123",
  inviteCodeExpiresAt: null,
  groceryStores: ["trader-joes", "target"],
  defaultStore: "target",
  mealSchedule: { breakfast: 0, lunch: 1, dinner: 3, snacks: 0 } as Household["mealSchedule"],
  defaultServings: 2,
  dietaryPreferences: [],
  groceryCategories: [],
  nutritionPriorities: [],
  createdAt: "",
  updatedAt: "",
};
const admin: HouseholdMember = { id: "m1", householdId: "h1", userId: "u1", role: "admin", displayName: "Sam", createdAt: "" };

const patches: Array<{ url: string; body: Partial<Household> }> = [];

describe("HouseholdSettings autosave", () => {
  beforeEach(() => {
    patches.length = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        patches.push({ url, body: JSON.parse(init.body as string) });
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(JSON.stringify([admin]), { status: 200 });
    }));
  });

  it("keeps every field edited before the save fires, and sends them together", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    const name = await screen.findByDisplayValue("Home");

    fireEvent.change(name, { target: { value: "Lake House" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /vegetarian/i }));

    expect(screen.getByDisplayValue("Lake House")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /vegetarian/i })).toBeChecked();
    await waitFor(() => expect(patches).toHaveLength(1), { timeout: 2000 });
    expect(patches[0]).toEqual({
      url: "/api/households/h1/preferences",
      body: { name: "Lake House", dietaryPreferences: ["vegetarian"] },
    });
  });

  it("moves the default store when that store is removed", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    await screen.findByDisplayValue("Home");

    fireEvent.click(screen.getByRole("checkbox", { name: "Target" }));

    await waitFor(() => expect(patches).toHaveLength(1), { timeout: 2000 });
    expect(patches[0].body).toEqual({ groceryStores: ["trader-joes"], defaultStore: "trader-joes" });
  });
});

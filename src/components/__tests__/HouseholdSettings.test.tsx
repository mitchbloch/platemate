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
  defaultServings: 2, householdSize: 2,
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

  it("saves the number of people eating", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    const people = await screen.findByLabelText("People eating");
    fireEvent.focus(people);
    fireEvent.change(people, { target: { value: "3" } });
    fireEvent.blur(people);
    await waitFor(() => expect(patches).toHaveLength(1), { timeout: 2000 });
    expect(patches[0].body).toEqual({ householdSize: 3 });
  });

  it("moves the default store when that store is removed", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    await screen.findByDisplayValue("Home");

    fireEvent.click(screen.getByRole("checkbox", { name: "Target" }));

    await waitFor(() => expect(patches).toHaveLength(1), { timeout: 2000 });
    expect(patches[0].body).toEqual({ groceryStores: ["trader-joes"], defaultStore: "trader-joes" });
  });
});

describe("HouseholdSettings members and invite code", () => {
  const partner: HouseholdMember = { ...admin, id: "m2", userId: "u2", role: "member", displayName: null };
  let calls: string[];
  let reply: () => Response;

  beforeEach(() => {
    calls = [];
    reply = () => new Response(JSON.stringify({ success: true, inviteCode: "NEW456" }), { status: 200 });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method) return new Response(JSON.stringify([admin, partner]), { status: 200 });
      calls.push(`${init.method} ${url}`);
      return reply();
    }));
    vi.stubGlobal("confirm", () => true);
    vi.stubGlobal("alert", vi.fn());
  });

  it("shows the invite code to admins only", async () => {
    const { unmount } = render(<HouseholdSettings household={household} currentUserId="u1" />);
    expect(await screen.findByText("ABC123")).toBeInTheDocument();
    unmount();

    render(<HouseholdSettings household={household} currentUserId="u2" />);
    await screen.findByText("Sam");
    expect(screen.queryByText("ABC123")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New code" })).not.toBeInTheDocument();
  });

  it("replaces the code on request", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "New code" }));
    expect(await screen.findByText("NEW456")).toBeInTheDocument();
    expect(calls).toEqual(["POST /api/households/h1/invite-code"]);
  });

  it("removes a member and shows the code that came with it", async () => {
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    expect(await screen.findByText("Unnamed member")).toBeInTheDocument(); // no name: not an id or email
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("NEW456")).toBeInTheDocument();
    expect(screen.queryByText("Unnamed member")).not.toBeInTheDocument();
    expect(calls).toEqual(["DELETE /api/households/h1/members/u2"]);
  });

  it("explains a refusal and changes nothing", async () => {
    reply = () => new Response(JSON.stringify({ error: "A household needs at least one admin" }), { status: 409 });
    render(<HouseholdSettings household={household} currentUserId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(alert).toHaveBeenCalledWith("A household needs at least one admin"));
    expect(screen.getByText("Unnamed member")).toBeInTheDocument();
    expect(screen.getByText("ABC123")).toBeInTheDocument();
  });
});

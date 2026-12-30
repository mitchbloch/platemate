import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({ mine: ["h1", "h2"], updates: [] as unknown[] }));
vi.mock("@/lib/supabase/auth", () => ({ getUserId: async () => "u1" }));
vi.mock("@/lib/household", () => ({ getHousehold: async (id: string) => (state.mine.includes(id) ? { id } : null) }));
vi.mock("@/lib/userProfile", () => ({
  getUserProfile: async () => null,
  updateUserProfile: async (_id: string, updates: unknown) => { state.updates.push(updates); },
}));

import { PATCH } from "../profile/route";

const patch = (body: unknown) => PATCH(new NextRequest("http://x/api/user/profile", { method: "PATCH", body: JSON.stringify(body) }));
beforeEach(() => { state.updates = []; });

it("switches to a household they belong to", async () => {
  expect((await patch({ activeHouseholdId: "h2" })).status).toBe(200);
  expect(state.updates).toEqual([expect.objectContaining({ activeHouseholdId: "h2" })]);
});

it.each(["h9", null, {}])("refuses a household they aren't in (%s)", async (activeHouseholdId) => {
  expect((await patch({ activeHouseholdId })).status).toBe(403);
  expect(state.updates).toEqual([]);
});

it("still saves the rest of the profile without one", async () => {
  expect((await patch({ onboardingCompleted: true })).status).toBe(200);
});

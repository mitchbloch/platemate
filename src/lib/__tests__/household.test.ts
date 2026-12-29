import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  result: { data: null, error: null } as { data: unknown; error: unknown },
  calls: [] as unknown[][],
}));
vi.mock("@/lib/supabase/server", () => {
  const query: Record<string, unknown> = {
    then: (resolve: (r: unknown) => void) => resolve(state.result),
  };
  for (const method of ["from", "update", "eq", "select", "rpc"]) {
    query[method] = (...args: unknown[]) => {
      state.calls.push([method, ...args]);
      return query;
    };
  }
  return { createClient: async () => ({ from: query.from, rpc: query.rpc }) };
});

import { NotAllowedError, removeMember, updateHouseholdPreferences, updateMemberRole } from "../household";

beforeEach(() => {
  state.calls = [];
  state.result = { data: [], error: null };
});

describe("household changes", () => {
  it("treat a change that touched no row as not allowed", async () => {
    await expect(updateMemberRole("h1", "u2", "admin")).rejects.toBeInstanceOf(NotAllowedError);
    await expect(updateHouseholdPreferences("h1", { name: "X" })).rejects.toBeInstanceOf(NotAllowedError);
  });

  it("succeed when a row changed", async () => {
    state.result = { data: [{ id: "h1" }], error: null };
    await expect(updateMemberRole("h1", "u2", "admin")).resolves.toBeUndefined();
    await expect(updateHouseholdPreferences("h1", { name: "X" })).resolves.toBeUndefined();
  });

  it("skip the database when there is nothing to save", async () => {
    await expect(updateHouseholdPreferences("h1", {})).resolves.toBeUndefined();
    expect(state.calls).toEqual([]);
  });

  it("remove a member through the function that also changes the code", async () => {
    state.result = { data: "newcode", error: null };
    expect(await removeMember("h1", "u2")).toBe("newcode");
    expect(state.calls).toEqual([["rpc", "remove_household_member", { p_household: "h1", p_user: "u2" }]]);
  });
});

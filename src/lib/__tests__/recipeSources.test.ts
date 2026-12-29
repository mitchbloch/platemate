import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ filters: [] as unknown[][], error: null as Error | null }));
vi.mock("../supabase/auth", () => ({ getActiveHouseholdId: async () => "hh" }));
vi.mock("../supabase/server", () => ({
  createClient: async () => {
    const q = {
      from: () => q,
      select: () => q,
      eq: (...args: unknown[]) => { db.filters.push(args); return q; },
      order: async () => ({ data: [{ id: "r1", title: "Soup", source_name: "Site", source_url: "https://x.com/" }], error: db.error }),
    };
    return q;
  },
}));

import { listRecipeSources } from "../recipes";

describe("listRecipeSources", () => {
  it("lists only the active household's recipes", async () => {
    expect(await listRecipeSources()).toEqual([{ id: "r1", title: "Soup", sourceName: "Site", sourceUrl: "https://x.com/" }]);
    expect(db.filters).toEqual([["household_id", "hh"]]);
  });

  it("passes a failure on", async () => {
    db.error = new Error("down");
    await expect(listRecipeSources()).rejects.toThrow("down");
  });
});

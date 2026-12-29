import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  tables: {} as Record<string, unknown[] | null>,
  queries: [] as { table: string; filters: Record<string, unknown> }[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (db.cookie ? { value: db.cookie } : undefined) }),
}));
vi.mock("../supabase/auth", () => ({ getActiveHouseholdId: async () => "hh" }));
vi.mock("../supabase/server", () => ({
  createClient: async () => ({
    from(table: string) {
      const query = { table, filters: {} as Record<string, unknown> };
      db.queries.push(query);
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => { query.filters[k] = v; return q; },
        limit: async () => ({ data: db.tables[table] ?? null, error: null }),
      };
      return q;
    },
  }),
}));

import { chooseWeek, getDefaultWeek } from "../defaultWeek";

const base = { currentWeek: "2026-12-20", pickedWeek: null, currentCompleted: false, nextHasMeals: false };

describe("chooseWeek", () => {
  it.each([
    ["this week by default", {}, "2026-12-20"],
    ["next week once it has a meal", { nextHasMeals: true }, "2026-12-27"],
    ["next week once this one is completed", { currentCompleted: true }, "2026-12-27"],
    ["a hand-picked week over everything", { pickedWeek: "2026-12-20", nextHasMeals: true, currentCompleted: true }, "2026-12-20"],
  ])("%s", (_name, over, expected) => expect(chooseWeek({ ...base, ...over })).toBe(expected));
});

describe("getDefaultWeek", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T18:00:00Z")); // Saturday in Boston
    db.cookie = undefined; db.tables = {}; db.queries = [];
  });
  afterEach(() => vi.useRealTimers());

  it("on Saturday, opens tomorrow's week if it is planned", async () => {
    db.tables = { meal_plan_recipes: [{ id: "m" }] };
    expect(await getDefaultWeek()).toEqual({ weekStart: "2026-12-27", currentWeek: "2026-12-20" });
    expect(db.queries.find((q) => q.table === "meal_plan_recipes")!.filters).toEqual({
      household_id: "hh", "meal_plans.week_start": "2026-12-27",
    });
  });
  it("on Saturday, stays on this week if nothing is planned", async () => {
    expect((await getDefaultWeek()).weekStart).toBe("2026-12-20");
  });
  it("uses the remembered week without any lookups", async () => {
    db.cookie = "2026-12-13";
    db.tables = { meal_plan_recipes: [{ id: "m" }] };
    expect((await getDefaultWeek()).weekStart).toBe("2026-12-13");
    expect(db.queries).toEqual([]);
  });
});

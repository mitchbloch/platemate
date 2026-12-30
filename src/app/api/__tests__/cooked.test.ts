// Recording what was cooked: the routes and queries, over rows in memory
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Row = Record<string, string>;
const db = vi.hoisted(() => ({ recipes: [] as Record<string, string>[], recipe_history: [] as Record<string, string>[], fail: false }));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1" }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(table: "recipes" | "recipe_history") {
      const tests: ((row: Row) => boolean)[] = [];
      let sorted = false;
      let remove = false;
      const run = () => {
        if (db.fail) return { data: null, error: { message: "relation is broken" } };
        const found = db[table].filter((row) => tests.every((test) => test(row)));
        if (remove) db[table] = db[table].filter((row) => !found.includes(row));
        return { data: sorted ? [...found].sort((a, b) => b.cooked_at.localeCompare(a.cooked_at)) : found, error: null };
      };
      const where = (test: (a: string, b: string) => boolean) => (column: string, value: string) => { tests.push((row) => test(row[column], value)); return q; };
      const q = {
        select: () => q,
        delete: () => { remove = true; return q; },
        eq: where((a, b) => a === b),
        gte: where((a, b) => a >= b),
        lt: where((a, b) => a < b),
        lte: where((a, b) => a <= b),
        in: (column: string, values: string[]) => { tests.push((row) => values.includes(row[column])); return q; },
        order: () => { sorted = true; return q; },
        maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
        insert: async (rows: Row[]) => { db[table].push(...rows); return { error: null }; },
        then: (resolve: (value: unknown) => void) => resolve(run()),
      };
      return q;
    },
  }),
}));

import { getCookedDates } from "@/lib/recipeHistory";
import { GET as history } from "../recipe-history/route";
import { DELETE, PUT } from "../recipes/[id]/cooked/route";

const request = (url = "http://x/api") => new NextRequest(url);
const recipe = (id: string) => ({ params: Promise.resolve({ id }) });
const cookedOn = (cooked_at: string, recipe_id = "r1", household_id = "h1") => ({ household_id, recipe_id, cooked_at });

beforeEach(() => {
  // Tuesday evening in Boston, already Wednesday in UTC
  vi.useFakeTimers({ now: new Date("2026-12-30T01:00:00Z"), toFake: ["Date"] });
  Object.assign(db, { recipes: [{ id: "r1", household_id: "h1" }, { id: "r9", household_id: "h2" }], recipe_history: [], fail: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("cooked today", () => {
  it("records today's date once, however often it is tapped", async () => {
    expect((await PUT(request(), recipe("r1"))).status).toBe(200);
    expect((await PUT(request(), recipe("r1"))).status).toBe(200);
    expect(db.recipe_history).toEqual([cookedOn("2026-12-29")]);
  });

  it("refuses a recipe of another household", async () => {
    expect((await PUT(request(), recipe("r9"))).status).toBe(404);
    expect(db.recipe_history).toEqual([]);
  });

  it("undoes only today, and only for this household", async () => {
    const others = [cookedOn("2026-12-20"), cookedOn("2026-12-29", "r2"), cookedOn("2026-12-29", "r1", "h2")];
    db.recipe_history = [...others, cookedOn("2026-12-29")];
    expect((await DELETE(request(), recipe("r1"))).status).toBe(200);
    expect(db.recipe_history).toEqual(others);
  });

  it("hides database errors", async () => {
    db.fail = true;
    for (const call of [PUT, DELETE]) {
      const res = await call(request(), recipe("r1"));
      expect(res.status).toBe(500);
      expect((await res.json()).error).not.toMatch(/relation/);
    }
  });

  it("tells today apart from the time before", async () => {
    expect(await getCookedDates("r1", "2026-12-29")).toEqual({ today: false, last: null });
    db.recipe_history = [cookedOn("2026-12-06"), cookedOn("2026-12-20"), cookedOn("2026-12-28", "r1", "h2")];
    expect(await getCookedDates("r1", "2026-12-29")).toEqual({ today: false, last: "2026-12-20" });
    db.recipe_history.push(cookedOn("2026-12-29"), cookedOn("2026-12-29"));
    expect(await getCookedDates("r1", "2026-12-29")).toEqual({ today: true, last: "2026-12-20" });
  });
});

describe("what was cooked in a week", () => {
  it("counts Sunday to Saturday, each recipe once", async () => {
    db.recipe_history = [
      cookedOn("2026-12-19", "before"), cookedOn("2026-12-20", "sunday"), cookedOn("2026-12-22", "tuesday"), cookedOn("2026-12-24", "tuesday"),
      cookedOn("2026-12-26", "saturday"), cookedOn("2026-12-27", "after"), cookedOn("2026-12-22", "theirs", "h2"),
    ];
    const res = await history(request("http://x/api/recipe-history?week=2026-12-20"));
    expect(await res.json()).toEqual(["sunday", "tuesday", "saturday"]);
  });

  it("refuses a date that isn't a week", async () => {
    expect((await history(request("http://x/api/recipe-history?week=2026-12-22"))).status).toBe(400);
  });

  it("still lists the last date of every recipe without one", async () => {
    db.recipe_history = [cookedOn("2026-12-06"), cookedOn("2026-12-22")];
    expect(await (await history(request("http://x/api/recipe-history"))).json()).toEqual({ r1: "2026-12-22" });
  });
});

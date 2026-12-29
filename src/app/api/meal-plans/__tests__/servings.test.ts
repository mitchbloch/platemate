import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

// The real query builder over a fake network, so the requests are the real ones
const network = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createClient("http://db.test", "key", { global: { fetch: network } }),
}));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h" }));

import { PATCH } from "../[id]/recipes/[recipeId]/route";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const patch = (body: string) =>
  PATCH(new NextRequest("http://x/api", { method: "PATCH", body }), { params: Promise.resolve({ id: "plan1", recipeId: "meal1" }) });
const request = (call: number) => {
  const [url, init] = network.mock.calls[call];
  return { url: new URL(String(url)), init };
};

describe("PATCH servings of a planned meal", () => {
  beforeEach(() => {
    network.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("saves the servings on that meal", async () => {
    network.mockResolvedValueOnce(json({ recipe_id: "r1" }));
    const res = await patch('{"servings":4}');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });

    const save = request(0);
    expect(save.url.pathname).toBe("/rest/v1/meal_plan_recipes");
    expect(save.url.searchParams.get("id")).toBe("eq.meal1");
    expect(save.url.searchParams.get("meal_plan_id")).toBe("eq.plan1");
    expect(JSON.parse(save.init.body)).toEqual({ servings_override: 4 });
  });

  it("goes back to the recipe's servings with null", async () => {
    network.mockResolvedValueOnce(json({ recipe_id: "r1" }));
    const res = await patch('{"servings":null}');
    expect(await res.json()).toEqual({ success: true });
    expect(JSON.parse(request(0).init.body)).toEqual({ servings_override: null });
  });

  it.each(['{"servings":0}', '{"servings":1.5}', '{"servings":101}', '{"servings":"4"}', "{}", "null", "not json"])("rejects %s", async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("answers 404 for a meal someone else removed", async () => {
    // How PostgREST answers a single-row update that matched nothing
    const none = { code: "PGRST116", message: "Cannot coerce the result to a single JSON object", details: "The result contains 0 rows", hint: null };
    network.mockResolvedValueOnce(json(none, 406));
    expect((await patch('{"servings":4}')).status).toBe(404);
  });

  it("doesn't leak database errors", async () => {
    network.mockResolvedValueOnce(json({ message: "secret detail" }, 400));
    const res = await patch('{"servings":4}');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't change the servings" });
  });
});

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { setMyRating, clearMyRating } = vi.hoisted(() => ({ setMyRating: vi.fn(), clearMyRating: vi.fn() }));
vi.mock("@/lib/recipeRatings", () => ({ setMyRating, clearMyRating }));
vi.mock("@/lib/recipes", () => ({ getRecipe: async (id: string) => (id === "r1" ? { id, householdId: "h1" } : null) }));

import { DELETE, PUT } from "../recipes/[id]/rating/route";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const put = (body: string) => new NextRequest("http://x", { method: "PUT", body });

describe("/api/recipes/[id]/rating", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves against the recipe's own household", async () => {
    expect((await PUT(put('{"rating":4}'), ctx("r1"))).status).toBe(200);
    expect(setMyRating).toHaveBeenCalledWith({ id: "r1", householdId: "h1" }, 4);
  });
  it.each(['{"rating":6}', '{"rating":"4"}', "{}", "nope", "null"])("rejects %s", async (body) => {
    expect((await PUT(put(body), ctx("r1"))).status).toBe(400);
    expect(setMyRating).not.toHaveBeenCalled();
  });
  it("404s for a recipe you can't see", async () => {
    expect((await PUT(put('{"rating":4}'), ctx("other"))).status).toBe(404);
  });
  it("clears your rating", async () => {
    expect((await DELETE(put(""), ctx("r1"))).status).toBe(200);
    expect(clearMyRating).toHaveBeenCalledWith("r1");
  });
});

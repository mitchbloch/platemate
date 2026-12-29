import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recipe } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  getRecipe: vi.fn(), updateRecipe: vi.fn(), consumeAiQuota: vi.fn(),
  create: vi.fn(),
}));
vi.mock("@/lib/recipes", () => ({ getRecipe: mocks.getRecipe, updateRecipe: mocks.updateRecipe }));
vi.mock("@/lib/aiQuota", () => ({ consumeAiQuota: mocks.consumeAiQuota }));
vi.mock("@anthropic-ai/sdk", () => ({
  APIConnectionTimeoutError: class extends Error {},
  APIUserAbortError: class extends Error {},
  default: class { messages = { create: mocks.create }; },
}));

import { PATCH } from "../recipes/[id]/route";
import { POST } from "../recipes/[id]/nutrition/route";

const nutrition = { calories: 400, protein: 20, carbs: 50, fat: 13, saturatedFat: 3, cholesterol: 40, fiber: 6, sodium: 500 };
const rice = { name: "rice", quantity: 2, unit: "cup", preparation: null, category: "grain", raw: "2 cup rice" };
const recipe = { id: "r1", title: "Rice Bowl", servings: 4, ingredients: [rice], instructions: ["Cook"], tags: [], nutrition, updatedAt: "t1" } as unknown as Recipe;
const ctx = { params: Promise.resolve({ id: "r1" }) };
const patch = (body: unknown) => PATCH(new NextRequest("http://x", { method: "PATCH", body: JSON.stringify(body) }), ctx);
const estimate = () => POST(new Request("http://x", { method: "POST" }), ctx);
const answer = (data: unknown) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(data) }] });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getRecipe.mockResolvedValue(recipe);
  mocks.updateRecipe.mockResolvedValue(true);
  mocks.consumeAiQuota.mockResolvedValue(null);
  mocks.create.mockResolvedValue(answer({ ...nutrition, calories: 410 }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("PATCH /api/recipes/[id]", () => {
  it("rescales nutrition with the servings", async () => {
    expect((await patch({ servings: 2, ingredients: [rice] })).status).toBe(200);
    const [, saved] = mocks.updateRecipe.mock.calls[0];
    expect(saved).toMatchObject({ servings: 2, nutrition: { calories: 800, cholesterol: 80, saturatedFat: 6 } });
    expect(saved).not.toHaveProperty("nutritionStale");
  });
  it("marks nutrition out of date when the ingredients change", async () => {
    await patch({ servings: 4, ingredients: [{ ...rice, quantity: 3 }] });
    const [, saved] = mocks.updateRecipe.mock.calls[0];
    expect(saved.nutritionStale).toBe(true);
    expect(saved).not.toHaveProperty("nutrition");
  });
  it("leaves nutrition alone for other edits, even when the body names it", async () => {
    await patch({ title: "Bowl", servings: 4, ingredients: [rice], nutrition: { calories: 1 }, nutritionStale: false });
    const [, saved] = mocks.updateRecipe.mock.calls[0];
    expect(saved).not.toHaveProperty("nutrition");
    expect(saved).not.toHaveProperty("nutritionStale");
  });
  it("404s for a recipe you can't see", async () => {
    mocks.getRecipe.mockResolvedValue(null);
    expect((await patch({ title: "Bowl" })).status).toBe(404);
    expect(mocks.updateRecipe).not.toHaveBeenCalled();
  });
});

describe("POST /api/recipes/[id]/nutrition", () => {
  it("estimates from the current ingredients and clears the out-of-date mark", async () => {
    const res = await estimate();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ nutrition: { ...nutrition, calories: 410 } });
    expect(mocks.consumeAiQuota).toHaveBeenCalledWith("import");
    expect(mocks.create.mock.calls[0][0].messages[0].content).toMatch(/Servings: 4[\s\S]*- 2 cup rice/);
    expect(mocks.updateRecipe).toHaveBeenCalledWith("r1", { nutrition: { ...nutrition, calories: 410 }, nutritionStale: false });
  });
  it("coerces values that aren't usable numbers", async () => {
    mocks.create.mockResolvedValue(answer({ ...nutrition, sodium: -5, fat: "lots" }));
    expect((await (await estimate()).json()).nutrition).toMatchObject({ sodium: 0, fat: 0, calories: 400 });
  });
  it("doesn't call Claude past the daily limit, for a missing recipe, or without ingredients", async () => {
    mocks.consumeAiQuota.mockResolvedValue("limit reached");
    expect((await estimate()).status).toBe(429);
    mocks.getRecipe.mockResolvedValue({ ...recipe, ingredients: [] });
    expect((await estimate()).status).toBe(400);
    mocks.getRecipe.mockResolvedValue(null);
    expect((await estimate()).status).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("discards the estimate when the recipe changed meanwhile", async () => {
    mocks.getRecipe.mockResolvedValueOnce(recipe).mockResolvedValueOnce({ ...recipe, updatedAt: "t2" });
    expect((await estimate()).status).toBe(409);
    expect(mocks.updateRecipe).not.toHaveBeenCalled();
  });
  it("keeps the old values and hides the details when the call fails", async () => {
    mocks.create.mockRejectedValue(new Error("secret detail"));
    const res = await estimate();
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/secret/);
    expect(mocks.updateRecipe).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { RECIPE_MODEL } from "@/lib/models";
import type { RecipeGeneration } from "@/lib/types";

const state = {
  generation: null as RecipeGeneration | null,
  claude: { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] } as { stop_reason: string; content: { type: string; text: string }[] },
  created: [] as string[],
  appended: [] as unknown[],
  lastRequest: null as Record<string, unknown> | null,
  lastOptions: null as { timeout: number; signal: AbortSignal; maxRetries: number } | null,
  quotaKinds: [] as string[],
  quota: null as string | Error | null,
  appendThrows: null as Error | null,
};

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: async (req: Record<string, unknown>, options: typeof state.lastOptions) => { state.lastRequest = req; state.lastOptions = options; return state.claude; } };
  },
}));
vi.mock("@/lib/aiQuota", () => ({
  consumeAiQuota: async (kind: string) => {
    state.quotaKinds.push(kind);
    if (state.quota instanceof Error) throw state.quota;
    return state.quota;
  },
}));
vi.mock("@/lib/recipes", () => ({ listRecipes: async () => [{ id: "a", title: "Chicken Tacos", mealType: "dinner", ingredients: [] }] }));
vi.mock("@/lib/household", () => ({ getHousehold: async () => ({ defaultServings: 2, dietaryPreferences: [], nutritionPriorities: [] }) }));
vi.mock("@/lib/supabase/auth", () => ({ getActiveHouseholdId: async () => "h1" }));
vi.mock("@/lib/recipeGenerations", () => ({
  GenerationConflictError: class extends Error { constructor() { super("Someone else just added to this chat — reload to see it"); } },
  listActiveGenerations: async () => [],
  getGeneration: async () => state.generation,
  createGeneration: async (msg: string) => { state.created.push(msg); return { ...base(), id: "g-new" }; },
  appendTurn: async (gen: { id: string }, turn: unknown, draft: unknown) => {
    if (state.appendThrows) throw state.appendThrows;
    state.appended.push({ id: gen.id, turn, draft });
    return { ...base(), id: gen.id };
  },
}));

import { POST } from "../route";

function base(): RecipeGeneration {
  return { id: "g1", householdId: "h1", createdBy: "u1", title: "t", messages: [], draft: null, status: "active", savedRecipeId: null, createdAt: "", updatedAt: "" };
}
function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/generate", { method: "POST", body: JSON.stringify(body) }));
}

describe("POST /api/generate", () => {
  beforeEach(() => {
    state.generation = null;
    state.created = [];
    state.appended = [];
    state.lastRequest = null;
    state.lastOptions = null;
    state.quotaKinds = [];
    state.quota = null;
    state.appendThrows = null;
    state.claude = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ reply: "Sure", options: [{ title: "A", summary: "a" }], recipe: null, libraryMatches: [{ recipeId: "a", reason: "fits" }], seenIngredients: [] }) }] };
  });

  it("400s on an empty request", async () => {
    expect((await post({ message: "" })).status).toBe(400);
  });

  it("starts a new chat, calls Claude with the cached library digest, and persists both turns", async () => {
    const res = await post({ message: "Something with chicken" });
    expect(res.status).toBe(200);
    expect(state.created).toEqual(["Something with chicken"]);
    const req = state.lastRequest!;
    expect(req.model).toBe(RECIPE_MODEL);
    expect((req.system as { cache_control?: unknown }[]).at(-1)?.cache_control).toEqual({ type: "ephemeral" });
    expect((req.output_config as { format: { type: string } }).format.type).toBe("json_schema");
    expect((req.output_config as { effort: string }).effort).toBe("medium");
    // Thinking stays at the model default (adaptive): `disabled` 400s on Sonnet 5.5
    expect(req).not.toHaveProperty("thinking");
    const { turn, draft } = state.appended[0] as { turn: { user: { content: string }; assistant: { options: unknown[]; libraryMatches: { title: string }[] } }; draft: unknown };
    expect(turn.user.content).toBe("Something with chicken");
    expect(turn.assistant.options).toHaveLength(1);
    expect(turn.assistant.libraryMatches[0].title).toBe("Chicken Tacos");
    expect(draft).toBeNull();
  });

  it("replays history and appends to an existing chat", async () => {
    state.generation = { ...base(), messages: [
      { role: "user", content: "hi", photoCount: 0, seenIngredients: [], at: "" },
      { role: "assistant", reply: "hey", options: null, recipe: null, libraryMatches: [], at: "" },
    ] };
    const res = await post({ generationId: "g1", message: "Make option A" });
    expect(res.status).toBe(200);
    expect(state.created).toEqual([]);
    expect((state.lastRequest!.messages as unknown[]).length).toBe(3);
  });

  it("refuses after the turn cap", async () => {
    state.generation = { ...base(), messages: Array.from({ length: 20 }, () => ({ role: "user" as const, content: "x", photoCount: 0, seenIngredients: [], at: "" })) };
    expect((await post({ generationId: "g1", message: "more" })).status).toBe(409);
    expect(state.lastRequest).toBeNull();
  });

  it("404s for an unknown chat and 409s for a saved one", async () => {
    expect((await post({ generationId: "missing", message: "x" })).status).toBe(404);
    state.generation = { ...base(), status: "saved", savedRecipeId: "r1" };
    expect((await post({ generationId: "g1", message: "x" })).status).toBe(409);
  });

  it("429s at the daily limit, before calling Claude", async () => {
    state.quota = "You've reached today's limit for recipe generation — try again tomorrow";
    const res = await post({ message: "x" });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: state.quota, reason: "rate_limited" });
    expect(state.lastRequest).toBeNull();
    expect(state.created).toEqual([]);
  });

  it("doesn't call Claude when the limit can't be checked", async () => {
    state.quota = new Error("Couldn't check your daily limit");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({ message: "x" })).status).toBe(500);
    expect(state.lastRequest).toBeNull();
    spy.mockRestore();
  });

  it("counts a turn that Claude refuses, though nothing is saved", async () => {
    state.claude = { stop_reason: "refusal", content: [] };
    await post({ message: "x" });
    expect(state.quotaKinds).toEqual(["generate"]);
    expect(state.appended).toEqual([]);
  });

  it("doesn't count requests rejected before Claude is needed", async () => {
    await post({ message: "" });
    await post({ generationId: "missing", message: "x" });
    expect(state.quotaKinds).toEqual([]);
  });

  it("makes one attempt that ends before Vercel stops the function", async () => {
    await post({ message: "x" });
    expect(state.lastOptions!.maxRetries).toBe(0);
    expect(state.lastOptions!.timeout).toBeGreaterThan(50_000);
    expect(state.lastOptions!.timeout).toBeLessThanOrEqual(55_000);
    expect(state.lastOptions!.signal).toBeInstanceOf(AbortSignal);
  });

  it("409s (not 500) when a partner appended to the same chat first", async () => {
    const { GenerationConflictError } = await import("@/lib/recipeGenerations");
    state.appendThrows = new GenerationConflictError();
    const res = await post({ message: "x" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/reload/);
  });

  it("hides internal error detail behind a generic 500", async () => {
    state.appendThrows = new Error('duplicate key value violates unique constraint "recipe_generations_pkey"');
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post({ message: "x" });
    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toMatch(/constraint/);
    spy.mockRestore();
  });

  it("surfaces a refusal without persisting anything", async () => {
    state.claude = { stop_reason: "refusal", content: [] };
    expect((await post({ message: "x" })).status).toBe(422);
    expect(state.appended).toEqual([]);
  });
});

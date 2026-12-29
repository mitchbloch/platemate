import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Input = { text: string; images: string[]; sourceUrl: string | null };
const state = vi.hoisted(() => ({
  parse: null as null | ((input: Input) => Promise<unknown>),
  calls: [] as Input[],
  deadlines: [] as { remainingMs(): number }[],
  quota: null as null | ((kind: string) => Promise<string | null>),
  library: null as null | (() => Promise<unknown[]>),
}));

vi.mock("@/lib/recipeParser", () => ({
  parseRecipeFromUserInput: (input: Input, deadline: { remainingMs(): number }) => {
    state.calls.push(input);
    state.deadlines.push(deadline);
    return state.parse!(input);
  },
}));
vi.mock("@/lib/recipes", () => ({ listRecipeSources: () => state.library!() }));
vi.mock("@/lib/aiQuota", () => ({ consumeAiQuota: (kind: string) => state.quota!(kind) }));

import { POST } from "../route";
import { ImportFailure } from "@/lib/import/failure";
import { MAX_IMAGE_BASE64_CHARS } from "@/lib/imageInput";

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/recipes/parse-text", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
}

let info: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.calls = [];
  state.deadlines = [];
  state.quota = async () => null;
  state.library = async () => [];
  state.parse = async () => ({ title: "Chili" });
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/recipes/parse-text", () => {
  it("parses trimmed text and returns the cleaned source URL to save", async () => {
    const res = await post({ text: "  1 lb turkey  ", sourceUrl: "https://www.instagram.com/reel/x/?igsh=abc" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ title: "Chili", sourceUrl: "https://www.instagram.com/reel/x/", sameName: null });
    expect(state.calls).toEqual([{ text: "1 lb turkey", images: [], sourceUrl: "https://www.instagram.com/reel/x/" }]);
  });

  it("gives Claude the import time budget (regression: no deadline meant 50s + retries past maxDuration)", async () => {
    await post({ text: "1 lb turkey" });
    expect(state.deadlines).toHaveLength(1);
    expect(state.deadlines[0].remainingMs()).toBeGreaterThan(50_000);
    expect(state.deadlines[0].remainingMs()).toBeLessThanOrEqual(57_000);
  });

  it("parses screenshots with no text", async () => {
    const res = await post({ images: ["/9j/AAAA", "/9j/BBBB"] });
    expect(res.status).toBe(200);
    expect(state.calls).toEqual([{ text: "", images: ["/9j/AAAA", "/9j/BBBB"], sourceUrl: null }]);
    expect(JSON.parse(info.mock.calls[0][1] as string)).toMatchObject({ source: "screenshots", outcome: "ok" });
  });

  it("counts the import before calling Claude", async () => {
    const kinds: string[] = [];
    state.quota = async (kind) => {
      kinds.push(kind);
      expect(state.calls).toEqual([]);
      return null;
    };
    await post({ text: "1 lb turkey" });
    expect(kinds).toEqual(["import"]);
    expect(state.calls).toHaveLength(1);
  });

  it("returns 429 at the daily limit without calling Claude", async () => {
    state.quota = async () => "You've reached today's import limit — try again tomorrow";
    const res = await post({ text: "1 lb turkey" });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "You've reached today's import limit — try again tomorrow", reason: "rate_limited" });
    expect(state.calls).toEqual([]);
  });

  it("doesn't call Claude when the limit can't be checked", async () => {
    state.quota = async () => { throw new Error("Couldn't check your daily limit — try again in a minute"); };
    expect((await post({ text: "1 lb turkey" })).status).toBe(500);
    expect(state.calls).toEqual([]);
  });

  it("maps no_recipe to a 422 that keeps the user in Paste Text", async () => {
    state.parse = async () => {
      throw new ImportFailure("no_recipe");
    };
    const res = await post({ text: "recipe in bio!", sourceUrl: "https://www.tiktok.com/@u/video/1" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: "Couldn't find a full recipe there (it may be behind a paywall).",
      reason: "no_recipe",
      canPaste: true,
      sourceUrl: "https://www.tiktok.com/@u/video/1",
    });
  });

  it.each([
    ["not json", "Invalid JSON body"],
    [{}, "Paste the recipe text or add a screenshot"],
    [{ text: "   ", images: [] }, "Paste the recipe text or add a screenshot"],
    [{ text: "x".repeat(50_001) }, "Recipe text is too long (max 50,000 characters)"],
    [{ images: ["a", "b", "c", "d", "e", "f"] }, "Up to 5 screenshots"],
    [{ images: ["A".repeat(MAX_IMAGE_BASE64_CHARS + 1)] }, "A screenshot is too large — try a smaller one"],
    [{ images: ["data:image/png;base64,AAAA"] }, "Screenshots must be base64 JPEG"],
    [{ images: "AAAA" }, "Screenshots must be a list"],
  ])("rejects bad input with 400, without counting it (%#)", async (body, error) => {
    state.quota = vi.fn();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(state.calls).toEqual([]);
    expect(state.quota).not.toHaveBeenCalled();
  });
});

describe("duplicates", () => {
  const saved = { id: "r1", title: "Lentil Soup", sourceName: "Example", sourceUrl: "http://example.com/r?utm_source=x" };
  const duplicate = { id: "r1", title: "Lentil Soup", sourceName: "Example" };
  const link = { text: "soup", sourceUrl: "https://www.example.com/r/" };

  it("stops at a link the household already has, without counting an import", async () => {
    state.library = async () => [saved];
    state.quota = vi.fn();
    state.parse = vi.fn();
    const res = await post(link);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "You already have this recipe.", reason: "duplicate", duplicate });
    expect(state.quota).not.toHaveBeenCalled();
    expect(state.parse).not.toHaveBeenCalled();
  });

  it("imports it anyway when asked", async () => {
    state.library = async () => [saved];
    expect((await post({ ...link, allowDuplicate: true })).status).toBe(200);
  });

  it("mentions a recipe with the same name", async () => {
    state.library = async () => [{ ...saved, sourceUrl: null }];
    state.parse = async () => ({ title: "Lentil soup!" });
    expect(await (await post(link)).json()).toMatchObject({ title: "Lentil soup!", sameName: duplicate });
  });

  it("still imports when the library can't be read", async () => {
    state.library = async () => { throw new Error("down"); };
    expect((await post(link)).status).toBe(200);
  });
});

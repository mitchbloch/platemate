import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { ImportSource } from "@/lib/import";

const state = vi.hoisted(() => ({
  extract: null as null | ((url: string) => Promise<unknown>),
  parse: null as null | ((source: unknown) => Promise<unknown>),
  quota: null as null | ((kind: string) => Promise<string | null>),
  library: null as null | (() => Promise<unknown[]>),
}));

vi.mock("@/lib/import", () => ({ IMPORT_BUDGET_MS: 57_000, EXTRACT_BUDGET_MS: 15_000, extractImportSource: (url: string) => state.extract!(url) }));
vi.mock("@/lib/recipeParser", () => ({ parseRecipe: (source: unknown) => state.parse!(source) }));
vi.mock("@/lib/recipes", () => ({ listRecipeSources: () => state.library!() }));
vi.mock("@/lib/aiQuota", () => ({ consumeAiQuota: (kind: string) => state.quota!(kind) }));

import { POST } from "../route";
import { ImportFailure } from "@/lib/import/failure";

const extracted: ImportSource = {
  sections: [{ label: "CAPTION", text: "1kg chicken" }],
  images: [],
  sourceName: "TikTok — Panacea Palm",
  imageUrl: null,
  sourceUrl: "https://www.tiktok.com/@panaceapalm/video/1",
};

function post(body: unknown) {
  return POST(new NextRequest("http://localhost/api/recipes/parse", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
}

let info: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.extract = async () => extracted;
  state.parse = async () => ({ title: "Kebabs" });
  state.quota = async () => null;
  state.library = async () => [];
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/recipes/parse", () => {
  it("extracts, parses and returns the recipe", async () => {
    let parsedSource: unknown;
    state.parse = async (source) => {
      parsedSource = source;
      return { title: "Kebabs" };
    };
    const res = await post({ url: "https://www.tiktok.com/t/ZPLPoL8uG/" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ title: "Kebabs", sourceUrl: "https://www.tiktok.com/@panaceapalm/video/1", sameName: null });
    expect(parsedSource).toBe(extracted);
    expect(info).toHaveBeenCalledWith("[import]", expect.stringContaining('"outcome":"ok"'));
  });

  it.each([
    ["blocked", "This site doesn't allow automatic import."],
    ["login_required", "This post is private or needs a login."],
    ["not_found", "Couldn't open that page — the link may be broken, or the site may not allow automatic import."],
    ["unsupported", "That link isn't a page we can read."],
    ["fetch_failed", "Couldn't reach that page."],
  ] as const)("maps an extraction failure (%s) to a 422 the form can act on", async (reason, message) => {
    state.extract = async () => {
      throw new ImportFailure(reason, "detail for logs");
    };
    const res = await post({ url: "https://www.budgetbytes.com/x/?utm_source=pinterest" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: message, reason, canPaste: true, sourceUrl: "https://www.budgetbytes.com/x/" });
    const logged = JSON.parse(info.mock.calls[0][1] as string);
    expect(logged).toMatchObject({ source: "web", outcome: "failed", stage: "extract", reason, detail: "detail for logs" });
  });

  it("maps a no-recipe parse to a 422 at the parse stage", async () => {
    state.parse = async () => {
      throw new ImportFailure("no_recipe");
    };
    const res = await post({ url: "https://www.tiktok.com/@u/video/1" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ reason: "no_recipe", canPaste: true });
    expect(JSON.parse(info.mock.calls[0][1] as string)).toMatchObject({ source: "tiktok", stage: "parse" });
  });

  it("counts the import before fetching anything or calling Claude", async () => {
    const order: string[] = [];
    state.quota = async (kind) => { order.push(`quota:${kind}`); return null; };
    state.extract = async () => { order.push("extract"); return extracted; };
    state.parse = async () => { order.push("parse"); return { title: "Kebabs" }; };
    await post({ url: "https://example.com/r" });
    expect(order).toEqual(["quota:import", "extract", "parse"]);
  });

  it("returns 429 at the daily limit without fetching or calling Claude", async () => {
    state.quota = async () => "You've reached today's import limit — try again tomorrow";
    state.extract = vi.fn();
    state.parse = vi.fn();
    const res = await post({ url: "https://example.com/r" });
    expect(res.status).toBe(429);
    // No canPaste: pasting the text instead would hit the same limit
    expect(await res.json()).toEqual({ error: "You've reached today's import limit — try again tomorrow", reason: "rate_limited" });
    expect(state.extract).not.toHaveBeenCalled();
    expect(state.parse).not.toHaveBeenCalled();
  });

  it("doesn't import when the limit can't be checked", async () => {
    state.quota = async () => { throw new Error("Couldn't check your daily limit — try again in a minute"); };
    state.extract = vi.fn();
    expect((await post({ url: "https://example.com/r" })).status).toBe(500);
    expect(state.extract).not.toHaveBeenCalled();
  });

  it("returns 500 for unexpected errors, without their details", async () => {
    state.parse = async () => {
      throw new Error("secret detail");
    };
    const res = await post({ url: "https://example.com/r" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Couldn't read the recipe right now — try again in a minute" });
  });

  it.each([
    ["not json", "Invalid JSON body"],
    [{}, "Missing required field: url"],
    [{ url: 42 }, "Missing required field: url"],
    [{ url: "not a url" }, "Invalid URL format"],
  ])("rejects bad input %j with 400, without counting it", async (body, error) => {
    state.quota = vi.fn();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(state.quota).not.toHaveBeenCalled();
  });
});

describe("duplicates", () => {
  const saved = { id: "r1", title: "Lentil Soup", sourceName: "Example", sourceUrl: "http://example.com/r?utm_source=x" };
  const duplicate = { id: "r1", title: "Lentil Soup", sourceName: "Example" };
  const link = { url: "https://www.example.com/r/" };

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

  it("recognizes a short link once it's resolved, before calling Claude", async () => {
    state.library = async () => [{ ...saved, sourceUrl: "https://www.tiktok.com/@panaceapalm/video/1" }];
    state.parse = vi.fn();
    const res = await post({ url: "https://vm.tiktok.com/ZMabc/" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ duplicate });
    expect(state.parse).not.toHaveBeenCalled();
  });
});

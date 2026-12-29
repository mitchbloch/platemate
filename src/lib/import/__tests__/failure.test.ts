import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportFailure, importErrorResult } from "../failure";

let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  info = vi.spyOn(console, "info").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("importErrorResult", () => {
  const ctx = { source: "web", stage: "extract" as const, started: Date.now() - 1_200, sourceUrl: "https://site.com/r" };

  it("turns an ImportFailure into a 422 the form can act on, logged with its reason", () => {
    const result = importErrorResult(new ImportFailure("blocked", "HTTP 403"), ctx);
    expect(result).toEqual({
      status: 422,
      body: { error: "This site doesn't allow automatic import.", reason: "blocked", canPaste: true, sourceUrl: "https://site.com/r" },
    });
    const logged = JSON.parse(info.mock.calls[0][1] as string);
    expect(logged).toMatchObject({ source: "web", outcome: "failed", stage: "extract", reason: "blocked", detail: "HTTP 403" });
    expect(logged.ms).toBeGreaterThanOrEqual(1_200);
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ["timeout", "That took too long."],
    ["too_long", "That recipe is too long to import in one go."],
    ["refused", "The assistant couldn't read that content."],
  ] as const)("offers Paste Text after %s", (reason, message) => {
    expect(importErrorResult(new ImportFailure(reason), ctx)).toMatchObject({ status: 422, body: { error: message, reason, canPaste: true } });
  });

  it.each([
    ["web", "Couldn't find a full recipe there (it may be behind a paywall)."],
    ["youtube", "That video's caption or description doesn't include the full recipe."],
    ["tiktok", "That video's caption or description doesn't include the full recipe."],
    ["text", "Couldn't find a full recipe in that."],
  ])("explains a missing recipe from %s", (source, message) => {
    const { body } = importErrorResult(new ImportFailure("no_recipe"), { ...ctx, source });
    expect(body).toMatchObject({ error: message, reason: "no_recipe", canPaste: true });
    // Every other failure reads the same whatever the source
    expect(importErrorResult(new ImportFailure("timeout"), { ...ctx, source }).body.error).toBe("That took too long.");
  });

  it("says when YouTube refused, which isn't always", () => {
    expect(importErrorResult(new ImportFailure("blocked"), { ...ctx, source: "youtube" }).body.error).toBe("YouTube wouldn't let the app read that video.");
  });

  it("turns anything else into a 500 that hides the cause, logged as an error", () => {
    expect(importErrorResult(new Error("secret detail"), ctx)).toEqual({
      status: 500,
      body: { error: "Couldn't read the recipe right now — try again in a minute" },
    });
    expect(JSON.parse(info.mock.calls[0][1] as string)).toMatchObject({ outcome: "error" });
    expect(error).toHaveBeenCalled();
    expect(importErrorResult("weird", ctx).status).toBe(500);
  });
});

describe("client-bundle safety (regression: d282e36)", () => {
  // RecipeGenerator (client) → recipeGeneration → recipeParser → … . A value
  // import of a Node module anywhere on that chain breaks `next build`.
  const read = (rel: string) => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const valueImports = (src: string) =>
    [...src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);

  it("failure.ts has no imports at all", () => {
    expect(valueImports(read("failure.ts"))).toEqual([]);
  });

  it("recipeParser.ts imports nothing Node-only (fetchPage only as a type)", () => {
    const imports = valueImports(read("../recipeParser.ts"));
    expect(imports.filter((i) => i.startsWith("node:"))).toEqual([]);
    expect(imports).not.toContain("./import/fetchPage");
    expect(imports).not.toContain("./import");
  });
});

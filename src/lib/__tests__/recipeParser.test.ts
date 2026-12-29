import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportSource } from "../import";
import { RECIPE_MODEL } from "../models";

const state = vi.hoisted(() => ({
  response: null as unknown,
  error: null as Error | null,
  lastRequest: null as Record<string, unknown> | null,
  lastOptions: null as Record<string, unknown> | null,
}));

const sdkErrors = vi.hoisted(() => ({
  APIConnectionTimeoutError: class APIConnectionTimeoutError extends Error {
    constructor() {
      super("Request timed out.");
    }
  },
  // What the SDK throws when our deadline's signal aborts the request
  APIUserAbortError: class APIUserAbortError extends Error {
    constructor() {
      super("Request was aborted.");
    }
  },
}));

vi.mock("@anthropic-ai/sdk", () => ({
  ...sdkErrors,
  default: class {
    messages = {
      create: async (req: Record<string, unknown>, options: Record<string, unknown>) => {
        state.lastRequest = req;
        state.lastOptions = options;
        if (state.error) throw state.error;
        return state.response;
      },
    };
  },
}));

import { buildRecipeRequestContent, parseRecipe, parseRecipeFromUserInput } from "../recipeParser";
import { createDeadline } from "../import/fetchPage";

const budget = () => createDeadline(30_000);
import { ImportFailure } from "../import/failure";

const recipeJson = (overrides: Record<string, unknown> = {}) => ({
  title: "Sheetpan Chicken Kebabs",
  description: null,
  cuisine: "middle-eastern",
  mealType: "dinner",
  difficulty: "easy",
  servings: 4,
  totalTimeMinutes: 40,
  ingredients: [
    { name: "ground chicken", quantity: 1, unit: "kg", preparation: null, category: "meat", raw: "1kg lean ground chicken", shoppingName: "ground chicken" },
  ],
  instructions: ["Bake at 190°C for 20–25 minutes."],
  nutrition: { calories: 586, protein: 62, carbs: 45, fat: 16, saturatedFat: 4, cholesterol: 150, fiber: 5, sodium: 900 },
  dietaryFlags: [],
  tags: [],
  imageUrl: "https://hallucinated.example/img.jpg",
  isSlowCooker: false,
  sourceName: "TikTok",
  ...overrides,
});

const reply = (data: unknown, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text: JSON.stringify(data) }] });

const source = (overrides: Partial<ImportSource> = {}): ImportSource => ({
  sections: [
    { label: "CAPTION", text: "High Protein Sheetpan Chicken Kebabs! 1kg lean ground chicken..." },
    { label: "TRANSCRIPT", text: "Get your onions, bell pepper and garlic" },
  ],
  images: [],
  sourceName: "TikTok — Panacea Palm",
  imageUrl: null,
  sourceUrl: "https://www.tiktok.com/@panaceapalm/video/7641621946563661078",
  ...overrides,
});

beforeEach(() => {
  state.response = reply(recipeJson());
  state.error = null;
  state.lastRequest = null;
  state.lastOptions = null;
});

describe("buildRecipeRequestContent", () => {
  it("labels each section and includes the source URL", () => {
    const content = buildRecipeRequestContent(source());
    expect(content).toBe(
      "Extract the recipe.\n\nSource URL: https://www.tiktok.com/@panaceapalm/video/7641621946563661078\n\n" +
        "=== CAPTION ===\nHigh Protein Sheetpan Chicken Kebabs! 1kg lean ground chicken...\n\n" +
        "=== TRANSCRIPT ===\nGet your onions, bell pepper and garlic",
    );
  });

  it("puts images before the text", () => {
    const content = buildRecipeRequestContent(source({ images: ["AAAA", "BBBB"], sourceUrl: null }));
    expect(Array.isArray(content)).toBe(true);
    const blocks = content as { type: string; source?: { data: string; media_type: string } }[];
    expect(blocks.map((b) => b.type)).toEqual(["image", "image", "text"]);
    expect(blocks[0].source).toMatchObject({ data: "AAAA", media_type: "image/jpeg" });
  });
});

describe("parseRecipe", () => {
  it("uses extraction's sourceName and imageUrl over the model's (regression: TikTok author was dropped)", async () => {
    const recipe = await parseRecipe(source(), budget());
    expect(recipe.sourceName).toBe("TikTok — Panacea Palm");
    expect(recipe.imageUrl).toBeNull(); // never the model's guess
  });

  it("falls back to the model's sourceName when extraction has none", async () => {
    const recipe = await parseRecipe(source({ sourceName: null, imageUrl: "https://static01.nyt.com/x.jpg" }), budget());
    expect(recipe.sourceName).toBe("TikTok");
    expect(recipe.imageUrl).toBe("https://static01.nyt.com/x.jpg");
  });

  it("sends one system prompt covering every section kind and the no-recipe rule", async () => {
    await parseRecipe(source(), budget());
    const system = state.lastRequest?.system as string;
    for (const label of ["STRUCTURED DATA", "PAGE TEXT", "CAPTION", "TRANSCRIPT", "USER TEXT"]) expect(system).toContain(label);
    expect(system).toContain("do not invent one");
    expect(system).toContain("shoppingName");
  });

  it("calls Sonnet 5.5 at low effort with structured output, no thinking override and no prefill", async () => {
    await parseRecipe(source(), budget());
    const req = state.lastRequest!;
    expect(req.model).toBe(RECIPE_MODEL);
    const config = req.output_config as { effort: string; format: { type: string } };
    expect(config.effort).toBe("low");
    expect(config.format.type).toBe("json_schema");
    // `thinking: {type: "disabled"}` 400s on Sonnet 5.5; leave the default (adaptive)
    expect(req).not.toHaveProperty("thinking");
    expect((req.messages as { role: string }[]).at(-1)?.role).toBe("user");
  });

  it("reads the text block when thinking blocks come first", async () => {
    state.response = { stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: JSON.stringify(recipeJson()) }] };
    await expect(parseRecipe(source(), budget())).resolves.toMatchObject({ title: "Sheetpan Chicken Kebabs" });
  });

  it("throws no_recipe when the model returns no ingredients", async () => {
    state.response = reply(recipeJson({ ingredients: [], instructions: [] }));
    await expect(parseRecipe(source(), budget())).rejects.toMatchObject({ reason: "no_recipe" });
    await expect(parseRecipe(source(), budget())).rejects.toBeInstanceOf(ImportFailure);
  });

  it("passes the remaining deadline as the request timeout without retries", async () => {
    await parseRecipe(source(), createDeadline(30_000));
    expect(state.lastOptions?.timeout).toBeGreaterThan(25_000);
    expect(state.lastOptions?.timeout).toBeLessThanOrEqual(27_000);
    expect(state.lastOptions?.maxRetries).toBe(0);
    expect(state.lastOptions?.signal).toBeInstanceOf(AbortSignal);
  });

  it("fails fast when the deadline is already spent", async () => {
    await expect(parseRecipe(source(), createDeadline(1_000))).rejects.toMatchObject({ reason: "timeout" });
    expect(state.lastRequest).toBeNull();
  });

  it("turns a Claude timeout into a failure with a way on (seen live 2026-11-01)", async () => {
    state.error = new sdkErrors.APIConnectionTimeoutError();
    await expect(parseRecipe(source(), createDeadline(30_000))).rejects.toMatchObject({ reason: "timeout" });
    state.error = new sdkErrors.APIUserAbortError();
    await expect(parseRecipe(source(), createDeadline(30_000))).rejects.toMatchObject({ reason: "timeout" });
  });

  it("passes other API errors on for the log (importErrorResult hides them from the user)", async () => {
    state.error = new Error("Could not resolve authentication method");
    await expect(parseRecipe(source(), budget())).rejects.toBe(state.error);
  });

  it("tells refusals and truncation apart", async () => {
    state.response = reply({}, "refusal");
    await expect(parseRecipe(source(), budget())).rejects.toMatchObject({ reason: "refused" });
    state.response = reply({}, "max_tokens");
    await expect(parseRecipe(source(), budget())).rejects.toMatchObject({ reason: "too_long" });
  });
});

describe("structured pages", () => {
  const lines = ["1kg lean ground chicken", "For the sauce:", "2 cloves garlic", "Parsley and mint, to serve"];
  const item = (name: string, sourceIndex: unknown) => ({ name, quantity: 1, unit: "kg", preparation: null, category: "other", shoppingName: name, sourceIndex });
  const structured = source({ sections: [{ label: "STRUCTURED DATA", text: "{}" }], ingredientLines: lines });
  const itemSchema = () =>
    (state.lastRequest!.output_config as { format: { schema: { properties: { ingredients: { items: { required: string[]; properties: object } } } } } })
      .format.schema.properties.ingredients.items;
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warn = vi.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => warn.mockRestore());

  it("asks for line numbers instead of copies, and takes the lines from the page", async () => {
    state.response = reply(recipeJson({ ingredients: [item("chicken", 0), item("garlic", 2), item("parsley", 3), item("mint", 3)] }));
    const recipe = await parseRecipe(structured, budget());
    expect(itemSchema().properties).not.toHaveProperty("raw");
    expect(itemSchema().required).toContain("sourceIndex");
    expect(recipe.ingredients.map((i) => i.raw)).toEqual([lines[0], lines[2], lines[3], lines[3]]);
    expect(recipe.ingredients[0]).not.toHaveProperty("sourceIndex");
    // The heading isn't an ingredient, and one line may hold two
    expect(recipe.importWarnings).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("writes the line itself when the number is no use", async () => {
    state.response = reply(recipeJson({ ingredients: [item("chicken", 99), item("garlic", "x")] }));
    expect((await parseRecipe(structured, budget())).ingredients.map((i) => i.raw)).toEqual(["1 kg chicken", "1 kg garlic"]);
  });

  it("names the lines that were left out, a few at most", async () => {
    state.response = reply(recipeJson({ ingredients: [item("chicken", 0), item("garlic", 2)] }));
    expect((await parseRecipe(structured, budget())).importWarnings).toEqual(["Not imported from the page: “Parsley and mint, to serve”."]);
    const many = { ...structured, ingredientLines: ["a", "b", "c", "d", "e", "f"] };
    state.response = reply(recipeJson({ ingredients: [item("a", 0)] }));
    expect((await parseRecipe(many, budget())).importWarnings).toEqual(["Not imported from the page: “b”, “c”, “d” and 2 more."]);
  });

  it("has the ingredients answered before the nutrition estimated from them", async () => {
    for (const from of [structured, source()]) {
      await parseRecipe(from, budget());
      const { properties } = (state.lastRequest!.output_config as { format: { schema: { properties: object } } }).format.schema;
      const order = Object.keys(properties);
      expect(order.indexOf("ingredients")).toBeLessThan(order.indexOf("nutrition"));
      expect(order.indexOf("servings")).toBeLessThan(order.indexOf("nutrition"));
    }
  });

  it("still asks for the line itself for every other source", async () => {
    await parseRecipe(source(), budget());
    expect(itemSchema().required).toContain("raw");
    expect(itemSchema().properties).not.toHaveProperty("sourceIndex");
  });
});

describe("import warnings", () => {
  const long = source({ sections: [{ label: "CAPTION", text: "Mix the chicken with the spices. ".repeat(12) }] });
  const warningsOf = async (from: ImportSource, over: object = {}) => {
    state.response = reply(recipeJson({ servingsStated: true, ...over }));
    return (await parseRecipe(from, budget())).importWarnings;
  };

  it("has nothing to say about a complete recipe", async () => {
    expect(await warningsOf(long)).toEqual([]);
  });
  it("mentions a very short source, but not text the user pasted", async () => {
    expect(await warningsOf(source())).toEqual(["The source was very short, so ingredients or steps may be missing."]);
    expect(await warningsOf(source({ sections: [{ label: "USER TEXT", text: "2 eggs" }] }))).toEqual([]);
    expect(await warningsOf(source({ sections: [], images: ["AAAA"] }))).toEqual([]);
  });
  it("says which servings were assumed", async () => {
    expect(await warningsOf(long, { servingsStated: false, servings: 2 })).toEqual(["The source doesn't say how many it serves. We assumed 2."]);
  });
  it("keeps a recipe without steps", async () => {
    expect(await warningsOf(long, { instructions: [] })).toEqual(["No steps were found. Add at least one to save the recipe."]);
  });
  it("passes on how the source was found", async () => {
    expect(await warningsOf({ ...long, note: "From TikTok" })).toEqual(["From TikTok"]);
  });
  it("tells the model not to fill gaps", async () => {
    await warningsOf(long);
    expect(state.lastRequest!.system).toContain("Do not invent ingredients or steps");
    expect(state.lastRequest!.system).not.toContain("infer reasonable missing details");
  });
});

describe("parseRecipeFromUserInput", () => {
  it("sends pasted text as a USER TEXT section", async () => {
    await parseRecipeFromUserInput({ text: "2 eggs, scrambled", images: [], sourceUrl: "https://instagram.com/p/x" }, budget());
    const messages = state.lastRequest?.messages as { content: string }[];
    expect(messages[0].content).toContain("=== USER TEXT ===\n2 eggs, scrambled");
    expect(messages[0].content).toContain("Source URL: https://instagram.com/p/x");
  });

  it("sends screenshots alone as image blocks with no empty text section", async () => {
    await parseRecipeFromUserInput({ text: "", images: ["AAAA"], sourceUrl: null }, budget());
    const content = (state.lastRequest?.messages as { content: { type: string; text?: string }[] }[])[0].content;
    expect(content.map((b) => b.type)).toEqual(["image", "text"]);
    expect(content[1].text).toBe("Extract the recipe.");
  });

  it("sends screenshots and text together", async () => {
    await parseRecipeFromUserInput({ text: "serves 4", images: ["AAAA", "BBBB"], sourceUrl: null }, budget());
    const content = (state.lastRequest?.messages as { content: { type: string; text?: string }[] }[])[0].content;
    expect(content.map((b) => b.type)).toEqual(["image", "image", "text"]);
    expect(content[2].text).toContain("=== USER TEXT ===\nserves 4");
  });
});

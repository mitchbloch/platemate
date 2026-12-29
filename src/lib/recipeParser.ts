import Anthropic, { APIConnectionTimeoutError, APIUserAbortError } from "@anthropic-ai/sdk";
import type { ParsedRecipe, Ingredient, DietaryFlag, NutritionInfo } from "./types";
import { withNutrientFlags } from "./nutritionChecks";
import {
  NUTRITION_KEYS,
  CUISINES,
  MEAL_TYPES,
  DIFFICULTIES,
  INGREDIENT_CATEGORIES,
  DIETARY_FLAGS,
  asEnum,
  asNumber,
  asStringOrNull,
} from "./recipeValidation";
import { RECIPE_MODEL } from "./models";
import { SHOPPING_NAME_RULES, normalizeShoppingName } from "./shoppingName";
import type { Deadline } from "./import/fetchPage";
import { ImportFailure } from "./import/failure";
import { contentLength } from "./import/text";
import type { ImportSource } from "./import";

// Lazy so importing this module (e.g. in tests) doesn't require an API key
let anthropicClient: Anthropic | null = null;
function getAnthropic(): Anthropic {
  return (anthropicClient ??= new Anthropic());
}


export const NUTRITION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: NUTRITION_KEYS,
  properties: Object.fromEntries(NUTRITION_KEYS.map((key) => [key, { type: "number" }])),
};

/** JSON Schema enforced via structured outputs — the API guarantees the
 *  response parses and conforms, eliminating malformed-JSON failures. */
export const RECIPE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title", "description", "cuisine", "mealType", "difficulty", "servings",
    "totalTimeMinutes", "ingredients", "instructions", "nutrition",
    "dietaryFlags", "tags", "imageUrl", "isSlowCooker", "sourceName",
  ],
  properties: {
    title: { type: "string" },
    description: { anyOf: [{ type: "string" }, { type: "null" }] },
    cuisine: { type: "string", enum: ["american", "italian", "mexican", "asian", "mediterranean", "indian", "middle-eastern", "french", "other"] },
    mealType: { type: "string", enum: ["breakfast", "lunch", "dinner", "snacks"] },
    difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
    servings: { type: "integer" },
    totalTimeMinutes: { anyOf: [{ type: "integer" }, { type: "null" }] },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "quantity", "unit", "preparation", "category", "raw", "shoppingName"],
        properties: {
          name: { type: "string" },
          quantity: { anyOf: [{ type: "number" }, { type: "null" }] },
          unit: { anyOf: [{ type: "string" }, { type: "null" }] },
          preparation: { anyOf: [{ type: "string" }, { type: "null" }] },
          category: { type: "string", enum: ["produce", "meat", "seafood", "dairy", "grain", "canned", "spice", "oil-vinegar", "condiment", "frozen", "other"] },
          raw: { type: "string" },
          shoppingName: { type: "string" },
        },
      },
    },
    instructions: { type: "array", items: { type: "string" } },
    nutrition: NUTRITION_JSON_SCHEMA,
    dietaryFlags: {
      type: "array",
      items: { type: "string", enum: ["vegetarian", "vegan", "gluten-free", "dairy-free", "nut-free", "shellfish-free"] },
    },
    tags: { type: "array", items: { type: "string" } },
    imageUrl: { anyOf: [{ type: "string" }, { type: "null" }] },
    isSlowCooker: { type: "boolean" },
    sourceName: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
} as const;

/** What only an import returns: whether the servings were in the source and,
 *  for structured data, which ingredient line each ingredient came from
 *  instead of a copy of it. The saved line is then the
 *  page's own, and it shows which lines were left out.
 *  Answers follow the order of the properties, so ingredients stay ahead of
 *  the nutrition that is estimated from them. */
function importSchema(numberedLines: boolean) {
  const { properties, required } = RECIPE_JSON_SCHEMA;
  const { items } = properties.ingredients;
  const { raw, ...fields } = items.properties;
  const item = numberedLines ? { sourceIndex: { type: "integer" }, ...fields } : { ...fields, raw };
  return {
    ...RECIPE_JSON_SCHEMA,
    required: [...required, "servingsStated"],
    properties: {
      ...properties, // replacing a key keeps its place
      ingredients: { type: "array", items: { ...items, required: Object.keys(item), properties: item } },
      servingsStated: { type: "boolean" },
    },
  };
}

const COMPLETENESS_RULES = `Extract the recipe in full, because a dropped ingredient becomes a missing item on the grocery list:
- Every ingredient in the source, in order, as separate lines (no merging or deduplicating), including garnishes, "for serving" items, and sauce/marinade sub-lists.
- Every instruction step, in order, one per source step, including finishing and serving steps.
- If the source repeats an ingredient in two components (e.g. sauce and marinade), list it twice with its component noted in "preparation".
- Where the format asks for "raw", it must be the ingredient line exactly as written in the source. Where it asks for "sourceIndex", it is the "index" of the recipeIngredient line the ingredient came from; when one line holds several items, repeat its index.

${SHOPPING_NAME_RULES}`;


export const NUTRITION_GUIDELINES = `Nutrition estimation guidelines:
- Estimate per serving based on the ingredients and serving count
- Be realistic — use typical portion sizes
- cholesterol in mg, saturatedFat in g, sodium in mg, fiber in g
- For cholesterol: eggs ~186mg each, shrimp ~170mg/3oz, chicken breast ~85mg/3oz, butter ~31mg/tbsp`;

const OTHER_FIELDS = `For dietaryFlags: include any that apply — "vegetarian", "vegan", "gluten-free", "dairy-free", "nut-free", "shellfish-free". Only include flags that are clearly true based on the ingredients.

For isSlowCooker: true if the recipe uses a slow cooker, crock pot, or instant pot on slow cook mode.
For sourceName: infer from the URL/page (e.g., "NYT Cooking", "Stealth Health", "Budget Bytes").
For imageUrl: return null (the image is taken from the page separately).`;

/** One prompt for every input — page, video, pasted text, screenshots — so
 *  the rules can't drift between import paths. */
const SYSTEM_PROMPT = `You are a recipe extraction and nutrition estimation assistant. You receive content about one recipe as labeled sections, possibly with screenshots or photos. Extract the recipe and estimate per-serving nutrition.

Sections you may receive:
- STRUCTURED DATA: schema.org Recipe JSON published by the recipe page. It is the most reliable source: use its numbered ingredient lines (recipeIngredient) and its instructions (a {"section", "steps"} item is a named group — keep the group name in each step, e.g. "Sauce: Whisk..."). recipeYield may be free text; durations are ISO 8601 (PT1H15M = 75 minutes). When it includes nutrition, use those per-serving values and estimate only the fields it lacks.
- PAGE TEXT: the visible text of a web page.
- CAPTION: the creator's caption or video description.
- TRANSCRIPT: an auto-generated transcript of the spoken audio. It may contain recognition errors. Use it to fill in quantities and steps the caption leaves out; when they conflict, the caption wins.
- USER TEXT: text the user pasted (notes, a caption, a message).
- Images: screenshots or photos (a caption, comments, a recipe card, a cookbook page). Read all of the recipe text in them and ignore app interface elements. Several images may be consecutive parts of one recipe.

The content may be informal or incomplete. Do not invent ingredients or steps that are not in the source, and leave a quantity null when it is not given. When there are ingredients but no steps, return an empty "instructions" array. "servingsStated" is whether the source says how many it serves or makes; when it does not, set "servings" to a sensible number for the amounts. When it does not contain a recipe — for example "recipe in bio", a teaser for a paywalled post, or an unrelated page — do not invent one: return empty "ingredients" and "instructions" arrays.

${COMPLETENESS_RULES}

${NUTRITION_GUIDELINES}

${OTHER_FIELDS}`;

/** Claude's nutrition values as finite, non-negative numbers */
export function coerceNutrition(data: unknown): NutritionInfo {
  const n = data as Record<string, unknown> | null | undefined;
  if (!n || typeof n !== "object" || typeof n.calories !== "number") {
    throw new Error("Missing nutrition data");
  }
  return Object.fromEntries(NUTRITION_KEYS.map((key) => [key, asNumber(n[key], 0)])) as unknown as NutritionInfo;
}

/** Validate the shape of parsed JSON matches ParsedRecipe.
 *  Claude's output is untrusted: enums, numbers, and nested shapes are all
 *  coerced to safe values rather than cast blindly. Steps may be missing. */
export function validateParsedRecipe(data: unknown): ParsedRecipe {
  if (!data || typeof data !== "object") {
    throw new Error("Recipe response is not an object");
  }
  const d = data as Record<string, unknown>;

  if (typeof d.title !== "string" || !d.title) {
    throw new Error("Missing recipe title");
  }
  if (!Array.isArray(d.ingredients) || d.ingredients.length === 0) {
    throw new Error("Missing ingredients");
  }

  const nutrition = coerceNutrition(d.nutrition);
  const servings = asNumber(d.servings, 4);

  const ingredients = (d.ingredients as Ingredient[]).map((ing) => ({
    name: typeof ing.name === "string" ? ing.name : "",
    quantity: typeof ing.quantity === "number" && Number.isFinite(ing.quantity) ? ing.quantity : null,
    unit: asStringOrNull(ing.unit),
    preparation: asStringOrNull(ing.preparation),
    category: asEnum(ing.category, INGREDIENT_CATEGORIES, "other"),
    raw: typeof ing.raw === "string" && ing.raw
      ? ing.raw
      : `${ing.quantity ?? ""} ${ing.unit ?? ""} ${ing.name ?? ""}`.trim(),
    shoppingName: normalizeShoppingName(ing.shoppingName),
  }));

  return {
    title: d.title,
    description: asStringOrNull(d.description),
    cuisine: asEnum(d.cuisine, CUISINES, "other"),
    mealType: asEnum(d.mealType, MEAL_TYPES, "dinner"),
    difficulty: asEnum(d.difficulty, DIFFICULTIES, "medium"),
    // servings divides quantities downstream — never allow 0
    servings: Math.max(1, Math.round(servings)),
    totalTimeMinutes: typeof d.totalTimeMinutes === "number" && Number.isFinite(d.totalTimeMinutes) && d.totalTimeMinutes > 0
      ? Math.round(d.totalTimeMinutes)
      : null,
    ingredients,
    instructions: Array.isArray(d.instructions) ? d.instructions.map(String) : [],
    nutrition,
    dietaryFlags: withNutrientFlags(
      Array.isArray(d.dietaryFlags)
        ? (d.dietaryFlags as unknown[]).filter((f): f is DietaryFlag => DIETARY_FLAGS.includes(f as DietaryFlag))
        : [],
      { nutrition, ingredients },
    ),
    tags: Array.isArray(d.tags) ? (d.tags as unknown[]).filter((t): t is string => typeof t === "string") : [],
    imageUrl: asStringOrNull(d.imageUrl),
    isSlowCooker: d.isSlowCooker === true,
    sourceName: asStringOrNull(d.sourceName),
  };
}

// Leave room to serialize the response before the function's maxDuration
const RESPONSE_MARGIN_MS = 3_000;

/** The user message: images first (the vision guidance in Anthropic's docs),
 *  then each labeled section. */
export function buildRecipeRequestContent(source: ImportSource): Anthropic.MessageParam["content"] {
  const header = source.sourceUrl ? `Extract the recipe.\n\nSource URL: ${source.sourceUrl}` : "Extract the recipe.";
  const text = [header, ...source.sections.map((s) => `=== ${s.label} ===\n${s.text}`)].join("\n\n");
  if (source.images.length === 0) return text;
  return [
    ...source.images.map((data) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: "image/jpeg" as const, data },
    })),
    { type: "text" as const, text },
  ];
}

/** One Claude call that must answer with JSON matching `schema`. Shared by
 *  recipe extraction and nutrition estimates. */
export async function requestJson(
  { system, content, schema, maxTokens }: {
    system: string;
    content: Anthropic.MessageParam["content"];
    schema: Record<string, unknown>;
    maxTokens: number;
  },
  deadline: Deadline,
): Promise<unknown> {
  const timeout = deadline.remainingMs() - RESPONSE_MARGIN_MS;
  if (timeout <= 0) throw new ImportFailure("timeout", "no time left for the model call");

  let message: Anthropic.Message;
  try {
    message = await getAnthropic().messages.create(
      {
        model: RECIPE_MODEL,
        max_tokens: maxTokens,
        system,
        // Structured outputs: the response is guaranteed to be valid JSON
        // conforming to the schema — no markdown fences, no missing fields.
        // `low` effort: extraction (Sonnet 5.5 levels are recalibrated; default is high).
        output_config: {
          effort: "low",
          format: { type: "json_schema", schema },
        },
        messages: [{ role: "user", content }],
      },
      // No retries: a retry can't finish inside the function's maxDuration
      { timeout, signal: deadline.signal, maxRetries: 0 },
    );
  } catch (err) {
    if (err instanceof APIConnectionTimeoutError || err instanceof APIUserAbortError) {
      throw new ImportFailure("timeout", "model call");
    }
    throw err; // missing key, outage, rate limit: ours to fix
  }

  if (message.stop_reason === "refusal") {
    throw new ImportFailure("refused", "model refusal");
  }
  if (message.stop_reason === "max_tokens") {
    throw new ImportFailure("too_long", "model output limit");
  }

  const answer = message.content.find((block) => block.type === "text");
  if (!answer) {
    throw new Error("Unexpected response format from Claude");
  }

  return JSON.parse(answer.text);
}

export type ImportedRecipe = ParsedRecipe & {
  /** What the user should check before saving */
  importWarnings: string[];
};

const SHORT_SOURCE_LENGTH = 300;
const MAX_LINES_SHOWN = 3;

function warningsFor(source: ImportSource, data: { servingsStated?: unknown }, recipe: ParsedRecipe, missingLines: string[]): string[] {
  const warnings = source.note ? [source.note] : [];
  const fromUser = source.images.length > 0 || source.sections.some((s) => s.label === "USER TEXT");
  if (!fromUser && !source.ingredientLines && contentLength(source.sections.map((s) => s.text).join("\n")) < SHORT_SOURCE_LENGTH) {
    warnings.push("The source was very short, so ingredients or steps may be missing.");
  }
  if (missingLines.length > 0) {
    const shown = missingLines.slice(0, MAX_LINES_SHOWN).map((line) => `“${line}”`).join(", ");
    const more = missingLines.length - MAX_LINES_SHOWN;
    warnings.push(`Not imported from the page: ${shown}${more > 0 ? ` and ${more} more` : ""}.`);
  }
  if (recipe.instructions.length === 0) warnings.push("No steps were found. Add at least one to save the recipe.");
  if (data.servingsStated === false) warnings.push(`The source doesn't say how many it serves. We assumed ${recipe.servings}.`);
  return warnings;
}

/** One Claude call: extracted source → validated recipe. Throws
 *  ImportFailure("no_recipe") when the content holds no recipe. */
export async function parseRecipe(source: ImportSource, deadline: Deadline): Promise<ImportedRecipe> {
  const lines = source.ingredientLines;
  const data = (await requestJson(
    {
      system: SYSTEM_PROMPT,
      content: buildRecipeRequestContent(source),
      schema: importSchema(lines !== undefined),
      maxTokens: 16000,
    },
    deadline,
  )) as { ingredients?: unknown; servingsStated?: unknown } | null;
  const items = Array.isArray(data?.ingredients) ? (data.ingredients as { sourceIndex?: unknown }[]) : null;
  if (!data || items?.length === 0) {
    throw new ImportFailure("no_recipe", "model found no recipe in the content");
  }
  const recipe = validateParsedRecipe(
    lines ? { ...data, ingredients: items?.map((item) => ({ ...item, raw: lines[item.sourceIndex as number] })) } : data,
  );

  // Headings ("For the sauce:") aren't ingredients
  const used = new Set(items?.map((item) => item.sourceIndex));
  const missingLines = (lines ?? []).filter((line, i) => !used.has(i) && !line.endsWith(":"));
  if (missingLines.length > 0) {
    console.warn("[import] ingredient lines left out", { sourceUrl: source.sourceUrl, missing: missingLines.length, of: lines?.length });
  }

  return {
    ...recipe,
    // Deterministic facts from extraction beat the model's guesses
    sourceName: source.sourceName ?? recipe.sourceName,
    imageUrl: source.imageUrl,
    importWarnings: warningsFor(source, data, recipe, missingLines),
  };
}

/** Parse what the user supplied by hand: pasted text (captions, notes,
 *  messages) and/or screenshots. At least one must be present. */
export async function parseRecipeFromUserInput(
  input: { text: string; images: string[]; sourceUrl: string | null },
  deadline: Deadline,
): Promise<ImportedRecipe> {
  return parseRecipe({
    sections: input.text ? [{ label: "USER TEXT", text: input.text }] : [],
    images: input.images,
    sourceName: null,
    imageUrl: null,
    sourceUrl: input.sourceUrl,
  }, deadline);
}

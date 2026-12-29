/**
 * Live eval of the recipe-generation prompt against the real Claude API —
 * no web layer, no auth. Fake household + a 3-recipe library; three turns
 * (open request → pick an option → revise). Run: npm run eval:generate
 * Exits 1 unless the first turn offers options and the others a plausible recipe.
 * Needs ANTHROPIC_API_KEY in .env.local. Costs a few cents.
 */
import Anthropic from "@anthropic-ai/sdk";
import { GENERATION_EFFORT, GENERATION_RESPONSE_SCHEMA, buildSystemBlocks, toApiMessages, userTurnContent, validateGenerationResponse } from "../src/lib/recipeGeneration";
import { RECIPE_MODEL } from "../src/lib/models";
import { nutritionWarnings } from "../src/lib/nutritionChecks";
import type { GenerationMessage, ParsedRecipe } from "../src/lib/types";
import { loadEnvFile } from "./loadEnv";

loadEnvFile(".env.local");
const client = new Anthropic();
// Defaults are what ships; override to compare, e.g. EVAL_MODEL=<model id> EVAL_EFFORT=high
const MODEL = process.env.EVAL_MODEL ?? RECIPE_MODEL;
const EFFORT = (process.env.EVAL_EFFORT ?? GENERATION_EFFORT) as "low" | "medium" | "high" | "xhigh" | "max";
const household = { defaultServings: 2, dietaryPreferences: [] as string[], nutritionPriorities: [{ nutrient: "cholesterol" as const, rank: 1 }, { nutrient: "saturatedFat" as const, rank: 2 }] };
const library = [
  { id: "lib-1", title: "Chicken Tacos", mealType: "dinner" as const, ingredients: [{ name: "chicken thighs", shoppingName: "chicken thighs", quantity: 1, unit: "lb", preparation: null, category: "meat" as const, raw: "" }, { name: "tortillas", quantity: 8, unit: null, preparation: null, category: "grain" as const, raw: "" }] },
  { id: "lib-2", title: "Lentil Soup", mealType: "lunch" as const, ingredients: [{ name: "lentils", quantity: 1, unit: "cup", preparation: null, category: "grain" as const, raw: "" }] },
  { id: "lib-3", title: "Greek Yogurt Bowl", mealType: "breakfast" as const, ingredients: [{ name: "greek yogurt", quantity: 1, unit: "cup", preparation: null, category: "dairy" as const, raw: "" }] },
];
const history: GenerationMessage[] = [];
async function turn(message: string) {
  const t0 = Date.now();
  const res = await client.messages.create({
    model: MODEL, max_tokens: 16000, system: buildSystemBlocks(household, library),
    messages: [...toApiMessages(history), { role: "user", content: userTurnContent(message, []) }],
    output_config: { effort: EFFORT, format: { type: "json_schema", schema: GENERATION_RESPONSE_SCHEMA } },
  });
  const text = res.content.find((b) => b.type === "text");
  const result = validateGenerationResponse(JSON.parse(text!.text), library);
  history.push({ role: "user", content: message, photoCount: 0, seenIngredients: result.seenIngredients, at: "" });
  history.push({ role: "assistant", reply: result.reply, options: result.options, recipe: result.recipe, libraryMatches: result.libraryMatches, at: "" });
  console.log(`\n--- ${message}  (${((Date.now() - t0) / 1000).toFixed(1)}s, stop=${res.stop_reason}, cache_read=${res.usage.cache_read_input_tokens ?? 0}, cache_write=${res.usage.cache_creation_input_tokens ?? 0})`);
  console.log("reply:", result.reply);
  if (result.options) console.log("options:", result.options.map((o) => o.title));
  if (result.libraryMatches.length) console.log("matches:", result.libraryMatches.map((m) => `${m.title} — ${m.reason}`));
  if (result.recipe) console.log(`recipe: ${result.recipe.title} · ${result.recipe.ingredients.length} ingredients · ${result.recipe.instructions.length} steps · chol ${result.recipe.nutrition.cholesterol}mg · shoppingNames: ${result.recipe.ingredients.map((i) => i.shoppingName).join(", ")}`);
  return result;
}
const problems: string[] = [];
function expectRecipe(when: string, recipe: ParsedRecipe | null) {
  if (!recipe) return problems.push(`${when}: no recipe`);
  if (recipe.ingredients.length < 5) problems.push(`${when}: only ${recipe.ingredients.length} ingredients`);
  problems.push(...nutritionWarnings(recipe).map((warning) => `${when}: ${warning}`));
}
async function main() {
  const { options } = await turn("I have chicken thighs and half a bag of rice, want something quick for tonight");
  if (!options?.length) problems.push("first turn: no options");
  expectRecipe("picked option", (await turn(`Let's make: ${options?.[0]?.title ?? "the first one"}`)).recipe);
  const { recipe } = await turn("Make it lower in cholesterol and serve 4");
  expectRecipe("revision", recipe);
  if (recipe && recipe.servings !== 4) problems.push(`revision: serves ${recipe.servings}, asked for 4`);
  console.log(problems.length ? `\nFAIL\n${problems.map((p) => `  ✗ ${p}`).join("\n")}` : "\nPASS");
  process.exit(problems.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });

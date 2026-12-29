import type { Deadline } from "./import/fetchPage";
import { NUTRITION_GUIDELINES, NUTRITION_JSON_SCHEMA, coerceNutrition, requestJson } from "./recipeParser";
import { ingredientRaw } from "./recipeValidation";
import type { NutritionInfo, Recipe } from "./types";

const SYSTEM_PROMPT = `You estimate the nutrition of one serving of a home-cooked recipe, from its ingredient list and number of servings.

${NUTRITION_GUIDELINES}`;

/** Estimate a saved recipe's nutrition again, from its current ingredients */
export async function estimateNutrition(
  recipe: Pick<Recipe, "title" | "servings" | "ingredients">,
  deadline: Deadline,
): Promise<NutritionInfo> {
  const data = await requestJson(
    {
      system: SYSTEM_PROMPT,
      content: [
        `Recipe: ${recipe.title}`,
        `Servings: ${recipe.servings}`,
        "Ingredients for the whole recipe:",
        ...recipe.ingredients.map((i) => `- ${ingredientRaw(i)}`),
      ].join("\n"),
      schema: NUTRITION_JSON_SCHEMA,
      maxTokens: 4000,
    },
    deadline,
  );
  return coerceNutrition(data);
}

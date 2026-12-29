import { NextResponse } from "next/server";
import { getRecipe, updateRecipe } from "@/lib/recipes";
import { estimateNutrition } from "@/lib/nutritionEstimate";
import { consumeAiQuota } from "@/lib/aiQuota";
import { IMPORT_BUDGET_MS } from "@/lib/import";
import { createDeadline } from "@/lib/import/fetchPage";

// One Claude call, within IMPORT_BUDGET_MS
export const maxDuration = 60;

/** POST /api/recipes/[id]/nutrition — Estimate the nutrition again */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const deadline = createDeadline(IMPORT_BUDGET_MS);
    const recipe = await getRecipe(id);
    if (!recipe) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    if (recipe.ingredients.length === 0) {
      return NextResponse.json({ error: "Add ingredients first" }, { status: 400 });
    }

    const limitMessage = await consumeAiQuota("import");
    if (limitMessage) return NextResponse.json({ error: limitMessage }, { status: 429 });

    const nutrition = await estimateNutrition(recipe, deadline);

    // Someone may have edited it meanwhile: these numbers are for the old version
    const latest = await getRecipe(id);
    if (latest?.updatedAt !== recipe.updatedAt) {
      return NextResponse.json({ error: "The recipe changed while estimating — try again" }, { status: 409 });
    }
    await updateRecipe(id, { nutrition, nutritionStale: false });
    return NextResponse.json({ nutrition });
  } catch (error) {
    console.error("[POST /api/recipes/nutrition]", error);
    return NextResponse.json({ error: "Couldn't estimate the nutrition — try again in a minute" }, { status: 500 });
  }
}

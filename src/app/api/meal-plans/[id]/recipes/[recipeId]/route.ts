import { NextRequest, NextResponse } from "next/server";
import { groceryListHasRecipe } from "@/lib/groceryList";
import { removeRecipeFromMealPlan, setPlannedServings } from "@/lib/mealPlans";
import { MAX_SERVINGS, isServings } from "@/lib/quantity";

/** PATCH { servings } — Plan this meal for a number of servings, or null for
 *  the recipe's own. `groceryListOutdated` says the list needs regenerating. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; recipeId: string }> },
) {
  try {
    const { id, recipeId: mealPlanRecipeId } = await params;
    const servings = (await request.json().catch(() => null))?.servings;
    if (servings !== null && !isServings(servings)) {
      return NextResponse.json({ error: `Servings must be a whole number from 1 to ${MAX_SERVINGS}` }, { status: 400 });
    }

    const recipeId = await setPlannedServings(id, mealPlanRecipeId, servings);
    if (!recipeId) {
      return NextResponse.json({ error: "That meal is no longer in the plan" }, { status: 404 });
    }

    // The servings are saved: a failed check must not look like a failed save
    const groceryListOutdated = await groceryListHasRecipe(id, recipeId).catch((error) => {
      console.error("[PATCH /api/meal-plans/recipes] grocery list check", error);
      return false;
    });
    return NextResponse.json({ success: true, groceryListOutdated });
  } catch (error) {
    console.error("[PATCH /api/meal-plans/recipes]", error);
    return NextResponse.json({ error: "Couldn't change the servings" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; recipeId: string }> },
) {
  try {
    const { recipeId } = await params;
    // recipeId here is the meal_plan_recipes row ID (not the recipe UUID)
    await removeRecipeFromMealPlan(recipeId);
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to remove recipe from plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

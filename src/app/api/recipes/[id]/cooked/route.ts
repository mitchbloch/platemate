import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getToday } from "@/lib/mealPlans";
import { logCookedRecipes, removeCooked } from "@/lib/recipeHistory";
import { recipeIdInActiveHousehold } from "@/lib/recipes";

type Context = { params: Promise<{ id: string }> };

/** Record that a recipe was cooked today. Doing it twice changes nothing. */
export async function PUT(_request: NextRequest, { params }: Context) {
  try {
    const recipeId = await recipeIdInActiveHousehold((await params).id);
    if (!recipeId) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    await logCookedRecipes([{ recipeId, cookedAt: getToday() }]);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Couldn't save that");
  }
}

/** Take it back. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    await removeCooked((await params).id, getToday());
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Couldn't undo that");
  }
}

import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getRecipe, updateRecipe, deleteRecipe } from "@/lib/recipes";
import { validateRecipeUpdate } from "@/lib/recipeValidation";
import { nutritionEdits } from "@/lib/nutrition";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const recipe = await getRecipe(id);

    if (!recipe) {
      return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    }

    return NextResponse.json(recipe);
  } catch (error) {
    return apiError(error, "Failed to fetch recipe");
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);

    const current = await getRecipe(id);
    if (!current) {
      return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    }

    const result = validateRecipeUpdate(body, current);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    await updateRecipe(id, { ...result.updates, ...nutritionEdits(current, result.updates) });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to update recipe");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    await deleteRecipe(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to delete recipe");
  }
}

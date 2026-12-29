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

    if (!recipe) return notFound();

    return NextResponse.json(recipe);
  } catch (error) {
    return apiError(error, "Failed to fetch recipe");
  }
}

const notFound = () => NextResponse.json({ error: "Recipe not found" }, { status: 404 });
const changed = () =>
  NextResponse.json({ error: "Someone changed this recipe while you were editing", reason: "changed" }, { status: 409 });

/** PATCH — Edit a recipe. `expectedUpdatedAt` is the version the edit started
 *  from: 409 if there is a newer one. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);

    const current = await getRecipe(id);
    if (!current) return notFound();

    const expected = body?.expectedUpdatedAt;
    if (expected !== undefined && typeof expected !== "string") {
      return NextResponse.json({ error: "Invalid expectedUpdatedAt" }, { status: 400 });
    }
    if (expected !== undefined && expected !== current.updatedAt) return changed();

    const result = validateRecipeUpdate(body, current);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    // Checked again as part of the update: another save may land in between
    const updated = await updateRecipe(id, { ...result.updates, ...nutritionEdits(current, result.updates) }, expected);
    if (!updated) return expected === undefined ? notFound() : changed();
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

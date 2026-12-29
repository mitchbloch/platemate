import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { isRating, MAX_RATING } from "@/lib/ratings";
import { clearMyRating, setMyRating } from "@/lib/recipeRatings";
import { getRecipe } from "@/lib/recipes";

type Context = { params: Promise<{ id: string }> };

/** Set your own rating for a recipe. */
export async function PUT(request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!isRating(body?.rating)) {
      return NextResponse.json({ error: `rating must be a whole number from 1 to ${MAX_RATING}` }, { status: 400 });
    }
    const recipe = await getRecipe(id);
    if (!recipe) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });

    await setMyRating(recipe, body.rating);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to save rating");
  }
}

/** Remove your own rating. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    await clearMyRating(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError(error, "Failed to clear rating");
  }
}

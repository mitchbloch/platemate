import { NextRequest, NextResponse } from "next/server";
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
    const message = error instanceof Error ? error.message : "Failed to save rating";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Remove your own rating. */
export async function DELETE(_request: NextRequest, { params }: Context) {
  try {
    const { id } = await params;
    await clearMyRating(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to clear rating";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

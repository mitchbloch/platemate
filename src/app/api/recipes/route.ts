import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { listRecipes, createRecipe } from "@/lib/recipes";
import { validateRecipeCreate } from "@/lib/recipeValidation";

export async function GET() {
  try {
    const recipes = await listRecipes();
    return NextResponse.json(recipes);
  } catch (error) {
    return apiError(error, "Failed to fetch recipes");
  }
}

export async function POST(request: NextRequest) {
  try {
    const result = validateRecipeCreate(await request.json().catch(() => null));
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    const id = await createRecipe(result.recipe);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return apiError(error, "Failed to create recipe");
  }
}

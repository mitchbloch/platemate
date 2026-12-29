import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getRecipeUsage } from "@/lib/recipeUsage";

/** GET /api/recipes/[id]/usage — What deleting this recipe would also remove */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(await getRecipeUsage((await params).id));
  } catch (error) {
    return apiError(error, "Failed to check where the recipe is used");
  }
}

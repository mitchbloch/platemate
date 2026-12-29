import { NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getLastCookedDates } from "@/lib/recipeHistory";

export async function GET() {
  try {
    const lastCookedDates = await getLastCookedDates();
    return NextResponse.json(lastCookedDates);
  } catch (error) {
    return apiError(error, "Failed to fetch recipe history");
  }
}

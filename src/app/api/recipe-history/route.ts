import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getLastCookedDates, getRecipesCookedInWeek } from "@/lib/recipeHistory";
import { isWeekStart, WEEK_START_ERROR } from "@/lib/weekDates";

/** The last date each recipe was cooked, or with `?week=` the ids of the
 *  recipes cooked during that week. */
export async function GET(request: NextRequest) {
  try {
    const week = request.nextUrl.searchParams.get("week");
    if (week === null) return NextResponse.json(await getLastCookedDates());
    if (!isWeekStart(week)) return NextResponse.json({ error: WEEK_START_ERROR }, { status: 400 });
    return NextResponse.json(await getRecipesCookedInWeek(week));
  } catch (error) {
    return apiError(error, "Failed to fetch recipe history");
  }
}

import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getMealPlanWithRecipes } from "@/lib/mealPlans";
import { getOrCreateGroceryListByWeek, syncRecipesIntoList } from "@/lib/groceryList";
import { isWeekStart, WEEK_START_ERROR } from "@/lib/weekDates";

export async function GET(request: NextRequest) {
  try {
    const week = request.nextUrl.searchParams.get("week");
    if (!isWeekStart(week)) {
      return NextResponse.json(
        { error: WEEK_START_ERROR },
        { status: 400 },
      );
    }

    const result = await getOrCreateGroceryListByWeek(week);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error, "Failed to fetch grocery list");
  }
}

/** Bring the week's list up to date with its plan; creates it if needed. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!isWeekStart(body.weekStart)) {
      return NextResponse.json(
        { error: WEEK_START_ERROR },
        { status: 400 },
      );
    }

    const [{ plan, meals }, { list }] = await Promise.all([
      getMealPlanWithRecipes(body.weekStart),
      getOrCreateGroceryListByWeek(body.weekStart),
    ]);
    return NextResponse.json(await syncRecipesIntoList(list, plan?.id ?? null, meals));
  } catch (error) {
    return apiError(error, "Failed to generate grocery list");
  }
}

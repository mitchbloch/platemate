import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getMealPlanWithSummaries, createMealPlan } from "@/lib/mealPlans";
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

    const result = await getMealPlanWithSummaries(week);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error, "Failed to fetch meal plan");
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!isWeekStart(body.weekStart)) {
      return NextResponse.json(
        { error: WEEK_START_ERROR },
        { status: 400 },
      );
    }

    const id = await createMealPlan(body.weekStart, body.notes);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return apiError(error, "Failed to create meal plan");
  }
}

import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getListPlan } from "@/lib/groceryList";
import { isWeekStart, WEEK_START_ERROR } from "@/lib/weekDates";

/** GET ?week= — What the week's list was built from, and what is planned now. */
export async function GET(request: NextRequest) {
  try {
    const week = request.nextUrl.searchParams.get("week");
    if (!isWeekStart(week)) return NextResponse.json({ error: WEEK_START_ERROR }, { status: 400 });
    return NextResponse.json(await getListPlan(week));
  } catch (error) {
    return apiError(error, "Failed to compare the list with the plan");
  }
}

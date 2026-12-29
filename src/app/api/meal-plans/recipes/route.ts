import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/apiError";
import { getMealPlanByWeek, createMealPlan, addRecipeToMealPlan } from "@/lib/mealPlans";
import { MEAL_TYPES } from "@/lib/recipeValidation";
import { isWeekStart, WEEK_START_ERROR } from "@/lib/weekDates";

/** Add a recipe to a meal plan. Auto-creates the plan if it doesn't exist for the given week. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.weekStart || !body.recipeId || !body.mealType) {
      return NextResponse.json(
        { error: "Missing required fields: weekStart, recipeId, mealType" },
        { status: 400 },
      );
    }

    if (!isWeekStart(body.weekStart)) {
      return NextResponse.json({ error: WEEK_START_ERROR }, { status: 400 });
    }

    if (typeof body.recipeId !== "string" || !MEAL_TYPES.includes(body.mealType)) {
      return NextResponse.json({ error: "Invalid recipeId or mealType" }, { status: 400 });
    }

    // Get or create the meal plan for this week
    let plan = await getMealPlanByWeek(body.weekStart);
    if (!plan) {
      const planId = await createMealPlan(body.weekStart);
      plan = { id: planId, householdId: "", weekStart: body.weekStart, notes: null, createdAt: "", updatedAt: "" };
    }

    const meal = await addRecipeToMealPlan(plan.id, body.recipeId, body.mealType);
    if (!meal) return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    return NextResponse.json(
      { planId: plan.id, id: meal.id, mealType: meal.mealType, servingsOverride: meal.servingsOverride },
      { status: 201 },
    );
  } catch (error) {
    return apiError(error, "Failed to add recipe to meal plan");
  }
}

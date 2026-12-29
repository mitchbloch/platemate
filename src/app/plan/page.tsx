import { Suspense } from "react";
import Nav from "@/components/Nav";
import WeeklyPlanner from "@/components/WeeklyPlanner";
import { listRecipes } from "@/lib/recipes";
import { getDefaultWeek } from "@/lib/defaultWeek";
import { getListPlan } from "@/lib/groceryList";
import { getMealPlanWithRecipes } from "@/lib/mealPlans";
import { getRatingAverages } from "@/lib/recipeRatings";
import { getLastCookedDates } from "@/lib/recipeHistory";
import { getHousehold } from "@/lib/household";
import { getActiveHouseholdId } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const { weekStart, currentWeek } = await getDefaultWeek();

  const [recipes, { plan, meals }, lastCookedDates, ratings, household, listPlan] = await Promise.all([
    listRecipes(),
    getMealPlanWithRecipes(weekStart),
    getLastCookedDates(),
    getRatingAverages(),
    getActiveHouseholdId().then(getHousehold),
    getListPlan(weekStart),
  ]);

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-5xl px-4 py-8">
        {/* useSearchParams needs a Suspense boundary */}
        <Suspense>
          <WeeklyPlanner
            initialRecipes={recipes}
            initialPlan={plan}
            initialMeals={meals}
            initialListPlan={listPlan}
            initialWeekStart={weekStart}
            currentWeekStart={currentWeek}
            lastCookedDates={lastCookedDates}
            ratings={ratings}
            householdSize={household?.householdSize ?? 2}
          />
        </Suspense>
      </main>
    </>
  );
}

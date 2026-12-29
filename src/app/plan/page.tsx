import { Suspense } from "react";
import Nav from "@/components/Nav";
import WeeklyPlanner from "@/components/WeeklyPlanner";
import { listRecipes } from "@/lib/recipes";
import { getDefaultWeek } from "@/lib/defaultWeek";
import { getMealPlanWithRecipes } from "@/lib/mealPlans";
import { getRatingAverages } from "@/lib/recipeRatings";
import { getLastCookedDates } from "@/lib/recipeHistory";

export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const { weekStart, currentWeek } = await getDefaultWeek();

  const [recipes, { plan, meals }, lastCookedDates, ratings] = await Promise.all([
    listRecipes(),
    getMealPlanWithRecipes(weekStart),
    getLastCookedDates(),
    getRatingAverages(),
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
            initialWeekStart={weekStart}
            currentWeekStart={currentWeek}
            lastCookedDates={lastCookedDates}
            ratings={ratings}
          />
        </Suspense>
      </main>
    </>
  );
}

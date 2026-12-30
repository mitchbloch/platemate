import Nav from "@/components/Nav";
import RecipeDetail from "@/components/RecipeDetail";
import { getRecipe } from "@/lib/recipes";
import { notFound } from "next/navigation";
import { backLinkFor } from "@/lib/navigation";
import { isServings } from "@/lib/quantity";
import { getRecipeRatings } from "@/lib/recipeRatings";
import { getDefaultWeek } from "@/lib/defaultWeek";
import { getListPlan } from "@/lib/groceryList";
import { getToday } from "@/lib/mealPlans";
import { getCookedDates } from "@/lib/recipeHistory";
import { nameWeek } from "@/lib/weekDates";
import { getActiveShare } from "@/lib/recipeShares";
import { getGenerationForRecipe } from "@/lib/recipeGenerations";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function RecipeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string | string[]; servings?: string | string[] }>;
}) {
  const [{ id }, { from, servings }] = await Promise.all([params, searchParams]);
  const back = backLinkFor(from);
  const planned = Number(servings);
  // Always go through the DAL: it converts snake_case rows to the Recipe
  // shape. Passing a raw row here is what made every edit look unsaved.
  const recipe = await getRecipe(id);
  if (!recipe) notFound();

  const today = getToday();
  const [share, generation, ratings, cooked, week] = await Promise.all([
    getActiveShare(recipe.id),
    getGenerationForRecipe(recipe.id),
    getRecipeRatings(recipe.id),
    getCookedDates(recipe.id, today),
    getDefaultWeek().then(async (week) => ({ ...week, ...(await getListPlan(week.weekStart)) })),
  ]);

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-3xl px-4 py-8">
        {/* key on updatedAt: after a save + router.refresh() the editor
            remounts with the fresh row instead of its stale local copy */}
        <RecipeDetail
          key={recipe.updatedAt}
          recipe={recipe}
          back={back}
          share={share}
          ratings={ratings}
          initialServings={isServings(planned) ? planned : undefined}
          cooked={cooked}
          plan={{ weekStart: week.weekStart, weekName: nameWeek(week.weekStart, week.currentWeek), planned: recipe.id in week.planned }}
        />
        {generation && (
          <p className="mt-6 border-t border-border pt-4 text-sm text-text-muted">
            Generated with Platemate.{" "}
            <Link href={`/recipes/generate?g=${generation.id}`} className="text-primary hover:text-primary-dark">
              See the conversation &rarr;
            </Link>
          </p>
        )}
      </main>
    </>
  );
}

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Recipe } from "@/lib/types";
import { deduplicateIngredients } from "@/lib/ingredientMerge";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

import RecipeDetail from "../RecipeDetail";
import WeeklyPlanner from "../WeeklyPlanner";

const recipe: Recipe = {
  id: "r1", householdId: "h", title: "Lentil Soup", sourceUrl: null, sourceName: null, description: null,
  cuisine: "american", mealType: "lunch", difficulty: "easy", servings: 2, totalTimeMinutes: null,
  ingredients: [
    { name: "lentils", quantity: 0.75, unit: "cup", preparation: null, raw: "3/4 cup lentils", category: "grain" },
    { name: "salt", quantity: null, unit: null, preparation: null, raw: "salt", category: "spice" },
  ],
  instructions: ["Simmer for 30 minutes."], nutrition: null, nutritionStale: false, dietaryFlags: [], tags: [],
  imageUrl: null, isSlowCooker: false, createdAt: "", updatedAt: "",
};
const meal = { id: "m1", householdId: "h", mealPlanId: "p1", recipeId: "r1", dayOfWeek: 0, mealType: "lunch" as const, servingsOverride: null as number | null, recipe };

const saves: { url: string; servings: number | null; answer: (body?: object, status?: number) => void }[] = [];
beforeEach(() => {
  saves.length = 0;
  window.history.replaceState(null, "", "/plan");
  vi.stubGlobal("alert", vi.fn());
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) =>
    new Promise<Response>((resolve) => {
      saves.push({
        url,
        servings: JSON.parse(init.body as string).servings,
        answer: (body = { success: true, groceryListOutdated: false }, status = 200) => resolve(new Response(JSON.stringify(body), { status })),
      });
    }),
  ));
});
afterEach(() => vi.unstubAllGlobals());

describe("servings on the plan", () => {
  const renderPlan = (servingsOverride: number | null = null) =>
    render(
      <WeeklyPlanner initialRecipes={[recipe]} initialPlan={null} initialMeals={[{ ...meal, servingsOverride }]} initialWeekStart="2026-09-13" currentWeekStart="2026-09-13" lastCookedDates={{}} ratings={{}} householdSize={2} />,
    );
  const stepper = () => within(screen.getByRole("group", { name: "Servings of Lentil Soup" }));
  const reminder = () => screen.queryByText(/grocery list was made before/);

  it("doubles in one tap, saves it, and opens the recipe at those servings", async () => {
    const user = userEvent.setup();
    renderPlan();
    await user.click(stepper().getByRole("button", { name: "Double" }));
    expect(stepper().getByText("4 servings")).toBeInTheDocument();
    expect(saves).toMatchObject([{ url: "/api/meal-plans/p1/recipes/m1", servings: 4 }]);
    const href = screen.getByRole("link", { name: /Lentil Soup/ }).getAttribute("href")!;
    expect(new URL(href, "http://x").searchParams.get("servings")).toBe("4");
    saves[0].answer();
    await waitFor(() => expect(reminder()).toBeNull());
  });

  it("stores no override once a meal is back at the recipe's servings", async () => {
    const user = userEvent.setup();
    renderPlan(3);
    await user.click(stepper().getByRole("button", { name: "One serving fewer" }));
    expect(saves[0].servings).toBeNull();
    expect(stepper().getByRole("button", { name: "Double" })).toBeInTheDocument();
  });

  it("combines quick taps so the last one wins", async () => {
    const user = userEvent.setup();
    renderPlan();
    const more = stepper().getByRole("button", { name: "One serving more" });
    await user.click(more);
    await user.click(more);
    await user.click(more);
    expect(stepper().getByText("5 servings")).toBeInTheDocument();
    expect(saves.map((s) => s.servings)).toEqual([3]);
    saves[0].answer();
    await waitFor(() => expect(saves.map((s) => s.servings)).toEqual([3, 5]));
  });

  it("goes back to the last saved servings when saving fails", async () => {
    const user = userEvent.setup();
    renderPlan();
    await user.click(stepper().getByRole("button", { name: "Double" }));
    saves[0].answer({ error: "That meal is no longer in the plan" }, 404);
    await waitFor(() => expect(stepper().getByText("2 servings")).toBeInTheDocument());
    expect(alert).toHaveBeenCalledWith("That meal is no longer in the plan");
  });

  it("reminds about an already made grocery list until the servings are put back", async () => {
    const user = userEvent.setup();
    renderPlan();
    await user.click(stepper().getByRole("button", { name: "Double" }));
    expect(reminder()).toBeNull();
    saves[0].answer({ success: true, groceryListOutdated: true });
    await waitFor(() => expect(reminder()).toBeInTheDocument());
    await user.click(stepper().getByRole("button", { name: "Reset to 2" }));
    expect(reminder()).toBeNull();
  });
});

describe("servings on the recipe page", () => {
  const renderRecipe = (initialServings?: number) =>
    render(
      <RecipeDetail recipe={recipe} back={{ href: "/recipes", label: "Back" }} share={null} ratings={{ mine: null, average: null, others: [] } as never} initialServings={initialServings} />,
    );

  it("scales amounts without saving anything, and warns that the steps aren't scaled", async () => {
    const user = userEvent.setup();
    renderRecipe();
    expect(screen.getByText(/3\/4/)).toBeInTheDocument();
    expect(screen.queryByText(/These steps are written for/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Double" }));
    expect(screen.getByText(/1 1\/2/)).toBeInTheDocument();
    expect(screen.getByText(/written for 2 servings/)).toBeInTheDocument();
    expect(saves).toEqual([]);
  });

  it("opens at the planned servings", () => {
    renderRecipe(3);
    expect(screen.getByText("3 servings")).toBeInTheDocument();
    expect(screen.getByText(/1 1\/8/)).toBeInTheDocument();
  });
});

it("doubles grocery amounts for a doubled meal, leaving others alone", () => {
  const other = { ...recipe, id: "r2" };
  const [lentils] = deduplicateIngredients([
    { meal: { ...meal, servingsOverride: 4 }, recipe },
    { meal: { ...meal, id: "m2", recipeId: "r2" }, recipe: other },
  ]).filter((i) => i.name.includes("lentil"));
  expect(lentils).toMatchObject({ quantity: 2.25, unit: "cup" });
});

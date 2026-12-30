// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Recipe } from "@/lib/types";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...rest }: React.ComponentProps<"a">) => <a href={href} {...rest}>{children}</a> };
});

import WeeklyPlanner from "../WeeklyPlanner";

function recipe(id: string, title: string, over: Partial<Recipe> = {}): Recipe {
  return {
    id, householdId: "h", title, sourceUrl: null, sourceName: null, description: null,
    cuisine: "american", mealType: "dinner", difficulty: "easy", servings: 2, totalTimeMinutes: null,
    ingredients: [], instructions: [], nutrition: null, nutritionStale: false, dietaryFlags: [], tags: [], imageUrl: null,
    isSlowCooker: false, createdAt: "", updatedAt: "", ...over,
  };
}
const recipes = [recipe("r1", "Chicken Tacos", { cuisine: "mexican" }), recipe("r2", "Lentil Soup")];

function renderPlanner() {
  return render(
    <WeeklyPlanner initialRecipes={recipes} initialMeals={[]} initialListPlan={{ builtFrom: null, planned: {}, completed: false }} initialWeekStart="2026-09-13" currentWeekStart="2026-09-13" lastCookedDates={{}} ratings={{ r2: 4 }} householdSize={2} />,
  );
}

describe("WeeklyPlanner picker", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/plan");
  });

  it("links each picker row to the recipe, carrying the way back to this picker state", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await user.click(screen.getByRole("button", { name: "Pick some meals for the week" }));
    await user.type(screen.getByLabelText("Search recipes"), "taco");
    await user.selectOptions(screen.getByLabelText("Filter by cuisine"), "mexican");

    const link = screen.getByRole("link", { name: /Chicken Tacos/ });
    const href = new URL(link.getAttribute("href")!, "http://x");
    expect(href.pathname).toBe("/recipes/r1");
    expect(href.searchParams.get("from")).toBe("/plan?add=1&q=taco&cuisine=mexican");
  });

  it("mirrors the open picker, query and filters into the URL", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await user.click(screen.getByRole("button", { name: "Pick some meals for the week" }));
    await user.type(screen.getByLabelText("Search recipes"), "lentil");
    await waitFor(() => expect(window.location.search).toBe("?add=1&q=lentil"));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("reopens the picker with its state when arriving via that URL (back from a recipe)", () => {
    window.history.replaceState(null, "", "/plan?add=1&q=lentil&type=dinner");
    renderPlanner();
    expect(screen.getByLabelText("Search recipes")).toHaveValue("lentil");
    expect(screen.getByLabelText("Filter by meal type")).toHaveValue("dinner");
    expect(screen.getByRole("link", { name: /Lentil Soup/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Chicken Tacos/ })).toBeNull();
  });

  it("ignores junk filter values in the URL", () => {
    window.history.replaceState(null, "", "/plan?add=1&cuisine=martian");
    renderPlanner();
    expect(screen.getByLabelText("Filter by cuisine")).toHaveValue("all");
  });

  it("filters the picker by rating and shows the average", async () => {
    const user = userEvent.setup();
    renderPlanner();
    await user.click(screen.getByRole("button", { name: "Pick some meals for the week" }));
    await user.selectOptions(screen.getByLabelText("Filter by rating"), "4+ stars");
    expect(screen.queryByRole("link", { name: /Chicken Tacos/ })).toBeNull();
    const link = screen.getByRole("link", { name: /Lentil Soup/ });
    expect(new URL(link.getAttribute("href")!, "http://x").searchParams.get("from")).toBe("/plan?add=1&rating=4");
    expect(screen.getByText("Rated 4 out of 5")).toBeInTheDocument();
  });
});

describe("WeeklyPlanner nutrition", () => {
  const nutrition = { calories: 480, protein: 30, carbs: 45, fat: 20, saturatedFat: 6, cholesterol: 120, fiber: 5, sodium: 500 };
  const lean = { ...nutrition, saturatedFat: 1, cholesterol: 10 };
  const rich = recipe("r3", "Rich Pasta", { nutrition, servings: 4 });
  const all = [rich, recipe("r4", "Mystery Stew"), recipe("r5", "Lean Salad", { nutrition: lean })];
  const meal = { id: "m1", householdId: "h", mealPlanId: "p", recipeId: "r3", dayOfWeek: 0, mealType: "dinner" as const, servingsOverride: null, recipe: rich };
  const renderWeek = (over: Partial<typeof meal> = {}) =>
    render(
      <WeeklyPlanner initialRecipes={all} initialMeals={[{ ...meal, ...over }]} initialListPlan={{ builtFrom: null, planned: {}, completed: false }} initialWeekStart="2026-09-13" currentWeekStart="2026-09-13" lastCookedDates={{}} ratings={{}} householdSize={2} />,
    );

  beforeEach(() => window.history.replaceState(null, "", "/plan"));

  it("sorts the picker heart-healthy first, with unknown nutrition last", async () => {
    const user = userEvent.setup();
    renderWeek();
    await user.click(screen.getByRole("button", { name: "+ Add more meals" }));
    expect(screen.getByRole("heading", { name: "Suggestions" })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Sort recipes"), "Heart-healthy first");
    expect(screen.queryByRole("heading", { name: "Suggestions" })).toBeNull();
    const titles = screen.getAllByTitle(/Rich Pasta|Mystery Stew|Lean Salad/).map((link) => link.getAttribute("title"));
    expect(titles).toEqual(["Lean Salad", "Mystery Stew"]); // Rich Pasta is already planned
    await waitFor(() => expect(window.location.search).toBe("?add=1&sort=heart"));
  });

  it("restores the sort from the URL and ignores junk", () => {
    window.history.replaceState(null, "", "/plan?add=1&sort=heart");
    const { unmount } = renderWeek();
    expect(screen.getByLabelText("Sort recipes")).toHaveValue("heart");
    unmount();
    window.history.replaceState(null, "", "/plan?add=1&sort=junk");
    renderWeek();
    expect(screen.getByLabelText("Sort recipes")).toHaveValue("suggested");
  });

  it("keeps the week's totals in view while picking", async () => {
    const user = userEvent.setup();
    renderWeek();
    expect(screen.getByRole("region", { name: "Weekly nutrition" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Add more meals" }));
    expect(screen.queryByRole("region", { name: "Weekly nutrition" })).toBeNull();
    expect(screen.getByRole("group", { name: "This week per person" })).toHaveTextContent("Chol 240 mg");
  });

  it("counts a planned serving count over the recipe's own", () => {
    renderWeek({ servingsOverride: 8 } as unknown as Partial<typeof meal>);
    expect(screen.getByRole("region", { name: "Weekly nutrition" })).toHaveTextContent("Cholesterol ≈ 480 mg");
  });
});

describe("asking what was cooked last week", () => {
  const meal = (r: Recipe) => ({ id: `m-${r.id}`, householdId: "h", mealPlanId: "p", recipeId: r.id, dayOfWeek: 0, mealType: "dinner", servingsOverride: null, recipe: r });

  async function goToNextWeek(cooked: string[]) {
    window.history.replaceState(null, "", "/plan");
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (url === "/api/meal-plans?week=2026-09-13") return Response.json({ plan: { id: "p" }, meals: recipes.map(meal) });
      if (url === "/api/recipe-history?week=2026-09-13") return Response.json(cooked);
      return Response.json({ plan: null, meals: [], builtFrom: null, planned: {}, completed: false });
    }));
    renderPlanner();
    await userEvent.click(screen.getByRole("button", { name: /Next/ }));
    await waitFor(() => expect(urls).toContain("/api/recipe-history?week=2026-09-13"));
  }

  it("asks only about meals not recorded during that week", async () => {
    await goToNextWeek(["r1"]);
    expect(await screen.findByRole("button", { name: "Log 1 meal" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Lentil Soup" })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Chicken Tacos" })).toBeNull();
  });

  it("doesn't ask when everything was recorded, on whichever day", async () => {
    await goToNextWeek(["r2", "r1"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("button", { name: /^Log/ })).toBeNull();
  });
});

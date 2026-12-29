// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Recipe } from "@/lib/types";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...rest }: React.ComponentProps<"a">) => <a href={href} {...rest}>{children}</a> };
});

import WeeklyPlanner from "../WeeklyPlanner";

const recipe = (id: string, title: string): Recipe => ({
  id, householdId: "h", title, sourceUrl: null, sourceName: null, description: null,
  cuisine: "american", mealType: "dinner", difficulty: "easy", servings: 2, totalTimeMinutes: null,
  ingredients: [], instructions: [], nutrition: null, nutritionStale: false, dietaryFlags: [], tags: [], imageUrl: null,
  isSlowCooker: false, createdAt: "", updatedAt: "",
});
const meal = (r: Recipe) => ({ id: `m-${r.id}`, householdId: "h", mealPlanId: "p", recipeId: r.id, dayOfWeek: 0, mealType: r.mealType, servingsOverride: null, recipe: r });
const [soup, tacos, pasta, stew] = [recipe("r1", "Soup"), recipe("r2", "Tacos"), recipe("r3", "Pasta"), recipe("r4", "Stew")];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** Saves wait here until the test answers them */
let saves: { method: string; answer: (response: Response) => Promise<void> }[];
/** What each week loads; missing means it can't be loaded */
let weeks: Record<string, ReturnType<typeof meal>[]>;
const loads = vi.fn();

const titles = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const next = () => screen.getByRole("button", { name: /^Next/ });
const prev = () => screen.getByRole("button", { name: /Prev$/ });

beforeEach(() => {
  window.history.replaceState(null, "", "/plan");
  document.cookie = "platemate-week=; max-age=0; path=/";
  saves = [];
  loads.mockReset();
  weeks = { "2026-09-13": [], "2026-09-20": [meal(stew)] };
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    if (init?.method === "POST" || init?.method === "DELETE") {
      return new Promise<Response>((resolve) => {
        saves.push({ method: init.method!, answer: (response) => act(async () => resolve(response)) });
      });
    }
    if (url.startsWith("/api/grocery-lists/plan")) return Promise.resolve(json({}, 500));
    const week = url.split("week=")[1];
    if (!week) return Promise.resolve(json({}));
    loads(week);
    return Promise.resolve(weeks[week] ? json({ plan: null, meals: weeks[week] }) : json({ error: "no" }, 500));
  }));
});

const open = (meals = [soup, tacos].map(meal)) =>
  render(
    <WeeklyPlanner initialRecipes={[soup, tacos, pasta, stew]} initialMeals={meals} initialListPlan={{ builtFrom: null, planned: {}, completed: false }}
      initialWeekStart="2026-09-13" currentWeekStart="2026-09-13" lastCookedDates={{}} ratings={{}} householdSize={2} />,
  );

async function addPasta(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "+ Add more meals" }));
  await user.type(screen.getByLabelText("Search recipes"), "pasta");
  await user.click(screen.getByRole("button", { name: "Add" }));
}
const added = json.bind(null, { planId: "p", id: "m-r3", mealType: "dinner", servingsOverride: null }, 201);

describe("adding a meal", () => {
  it("shows it at once, and lets you change it once saved", async () => {
    const user = userEvent.setup();
    open();
    await addPasta(user);
    expect(titles()).toEqual(["Soup", "Tacos", "Pasta"]);
    const card = () => screen.getByRole("heading", { name: "Pasta", level: 3 }).closest(".card-hover")!;
    expect(card()).toHaveAttribute("inert");
    await saves[0].answer(added());
    expect(titles()).toEqual(["Soup", "Tacos", "Pasta"]);
    expect(card()).not.toHaveAttribute("inert");
    expect(within(card() as HTMLElement).getByRole("button", { name: "Double" })).toBeInTheDocument();
  });

  it("takes it back with the reason when it can't be saved", async () => {
    const user = userEvent.setup();
    open();
    await addPasta(user);
    await saves[0].answer(json({ error: "Recipe not found" }, 404));
    expect(titles()).toEqual(["Soup", "Tacos"]);
    expect(screen.getByText(`Couldn't add "Pasta". Recipe not found.`)).toBeInTheDocument();
  });

  it("never shows up on another week", async () => {
    const user = userEvent.setup();
    open();
    await addPasta(user);
    await user.click(next());
    await waitFor(() => expect(titles()).toEqual(["Stew"]));
    await saves[0].answer(added());
    expect(titles()).toEqual(["Stew"]);
  });

  it("is there when you come back to the week before it was saved", async () => {
    const user = userEvent.setup();
    weeks["2026-09-13"] = [meal(soup)];
    open();
    await addPasta(user);
    await user.click(next());
    await waitFor(() => expect(titles()).toEqual(["Stew"]));
    await user.click(prev());
    await waitFor(() => expect(titles()).toEqual(["Soup"]));
    weeks["2026-09-13"] = [meal(soup), meal(pasta)];
    await saves[0].answer(added());
    await waitFor(() => expect(titles()).toEqual(["Soup", "Pasta"]));
  });
});

describe("removing a meal", () => {
  const removeFirst = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getAllByRole("button", { name: "Remove from this week" })[0]);

  it("puts it back in its place when that fails", async () => {
    const user = userEvent.setup();
    open();
    await removeFirst(user);
    expect(titles()).toEqual(["Tacos"]);
    await saves[0].answer(json({ error: "Failed to remove recipe from plan" }, 500));
    expect(titles()).toEqual(["Soup", "Tacos"]);
    expect(screen.getByText(`Couldn't remove "Soup". Try again.`)).toBeInTheDocument();
  });

  it("doesn't put it back on another week", async () => {
    const user = userEvent.setup();
    open();
    await removeFirst(user);
    await user.click(next());
    await waitFor(() => expect(titles()).toEqual(["Stew"]));
    await saves[0].answer(json({ error: "no" }, 500));
    expect(titles()).toEqual(["Stew"]);
  });
});

describe("a week that can't be loaded", () => {
  it("says so instead of looking empty, and loads on Retry", async () => {
    const user = userEvent.setup();
    delete weeks["2026-09-20"];
    open();
    await user.click(next());
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load this week.");
    expect(screen.queryByText("No meals planned yet")).toBeNull();
    expect(titles()).toEqual([]);
    expect(document.cookie).not.toContain("platemate-week=2026-09-20");

    weeks["2026-09-20"] = [meal(stew)];
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(titles()).toEqual(["Stew"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears when you go to a week that loads", async () => {
    const user = userEvent.setup();
    delete weeks["2026-09-20"];
    weeks["2026-09-13"] = [meal(soup)];
    open();
    await user.click(next());
    await screen.findByRole("alert");
    await user.click(prev());
    await waitFor(() => expect(titles()).toEqual(["Soup"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

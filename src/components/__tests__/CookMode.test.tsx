// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import type { Recipe } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...rest }: React.ComponentProps<"a">) => <a href={href} {...rest}>{children}</a> };
});
const wakeLock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useWakeLock", () => ({ useWakeLock: wakeLock }));

import RecipeDetail from "../RecipeDetail";

const recipe: Recipe = {
  id: "r1", householdId: "h", title: "Soup", sourceUrl: null, sourceName: null, description: null,
  cuisine: "american", mealType: "lunch", difficulty: "easy", servings: 2, totalTimeMinutes: null,
  ingredients: [
    { name: "rice", quantity: 0.75, unit: "cup", preparation: null, category: "grain", raw: "" },
    { name: "salt", quantity: null, unit: null, preparation: "to taste", category: "spice", raw: "" },
  ],
  instructions: ["Boil the rice", "Add salt"], nutrition: null, nutritionStale: false, dietaryFlags: [], tags: [], imageUrl: null,
  isSlowCooker: false, createdAt: "", updatedAt: "v1",
};
let calls: [method: string, url: string, body: unknown][];
let answer: () => Response;

beforeEach(() => {
  calls = [];
  answer = () => Response.json({ success: true });
  wakeLock.mockReset();
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push([init.method!, url, init.body ? JSON.parse(init.body as string) : undefined]);
    return answer();
  }));
});

function open(over: Partial<ComponentProps<typeof RecipeDetail>> = {}) {
  render(
    <RecipeDetail recipe={recipe} ratings={{ mine: null, others: [] }} cooked={{ today: false, last: null }}
      plan={{ weekStart: "2027-01-03", weekName: "next week", planned: false }} {...over} />,
  );
  return userEvent.setup();
}
const click = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole("button", { name }));

describe("cook mode", () => {
  it("keeps the screen on only while cooking", async () => {
    const user = open();
    expect(wakeLock).not.toHaveBeenCalled();
    await click(user, "Start cooking");
    expect(wakeLock).toHaveBeenCalledWith(true);
    // Nothing to tap by accident
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("ticks ingredients and steps, and keeps the ticks when leaving and coming back", async () => {
    const user = open();
    await click(user, "Start cooking");
    await user.click(screen.getByRole("checkbox", { name: /cup ?rice$/ }));
    await user.click(screen.getByRole("checkbox", { name: /Boil the rice/ }));
    await user.click(screen.getByRole("checkbox", { name: /Add salt/ }));
    await user.click(screen.getByRole("checkbox", { name: /Add salt/ }));
    await click(user, "Stop cooking");
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("checkbox")).toBeNull();
    await click(user, "Start cooking");
    expect(screen.getAllByRole("checkbox").map((box) => (box as HTMLInputElement).checked)).toEqual([true, false, true, false]);
    expect(calls).toEqual([]);
  });

  it("follows the servings chosen on the page, and can change them", async () => {
    const user = open({ initialServings: 4 });
    await click(user, "Start cooking");
    expect(screen.getByRole("checkbox", { name: /^1 1\/2 cup ?rice$/ })).toBeInTheDocument();
    expect(screen.getByText(/These steps are written for 2 servings/)).toBeInTheDocument();
    await click(user, "Reset to 2");
    expect(screen.getByRole("checkbox", { name: /^3\/4 cup ?rice$/ })).toBeInTheDocument();
    await click(user, "Stop cooking");
    expect(screen.getByText("2 servings", { selector: "[aria-live]" })).toBeInTheDocument();
  });
});

describe("cooked today", () => {
  it("records it from cook mode, shows it on the page, and can be undone", async () => {
    const user = open({ cooked: { today: false, last: "2026-12-20" } });
    expect(screen.getByText("Last cooked Dec 20")).toBeInTheDocument();
    await click(user, "Start cooking");
    await click(user, "I cooked this today");
    await click(user, "Stop cooking");
    expect(screen.getByRole("status")).toHaveTextContent("Cooked today");
    expect(screen.queryByRole("button", { name: "I cooked this today" })).toBeNull();
    await click(user, "Undo");
    expect(screen.getByRole("button", { name: "I cooked this today" })).toBeInTheDocument();
    expect(calls).toEqual([["PUT", "/api/recipes/r1/cooked", undefined], ["DELETE", "/api/recipes/r1/cooked", undefined]]);
  });

  it("doesn't claim it when saving fails", async () => {
    answer = () => Response.json({ error: "Couldn't save that" }, { status: 500 });
    const user = open();
    await click(user, "I cooked this today");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save that. Try again.");
    expect(screen.queryByText("Cooked today")).toBeNull();
  });
});

describe("add to plan", () => {
  it("names the week, adds the meal to it, and then links to the plan", async () => {
    const user = open();
    await click(user, "Add to next week");
    expect(await screen.findByRole("link", { name: "On the plan for next week" })).toHaveAttribute("href", "/plan");
    expect(calls).toEqual([["POST", "/api/meal-plans/recipes", { weekStart: "2027-01-03", recipeId: "r1", mealType: "lunch" }]]);
  });

  it("isn't offered for a recipe already planned", () => {
    open({ plan: { weekStart: "2027-01-03", weekName: "next week", planned: true } });
    expect(screen.queryByRole("button", { name: /^Add to/ })).toBeNull();
    expect(screen.getByRole("link", { name: "On the plan for next week" })).toBeInTheDocument();
  });

  it("says why it couldn't", async () => {
    answer = () => Response.json({ error: "Recipe not found" }, { status: 404 });
    const user = open();
    await click(user, "Add to next week");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't add it to the plan. Recipe not found.");
    expect(screen.getByRole("button", { name: "Add to next week" })).toBeEnabled();
  });
});

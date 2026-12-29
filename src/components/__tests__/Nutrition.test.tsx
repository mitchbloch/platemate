// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NutritionInfo } from "@/lib/types";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import EstimateNutritionButton from "../EstimateNutritionButton";
import NutritionBadge from "../NutritionBadge";
import WeeklyNutritionSummary from "../WeeklyNutritionSummary";

const nutrition = (over: Partial<NutritionInfo> = {}): NutritionInfo => ({
  calories: 480, protein: 30, carbs: 45, fat: 20, saturatedFat: 6, cholesterol: 120, fiber: 5, sodium: 500, ...over,
});

describe("NutritionBadge", () => {
  it("says the level in words, not only in color", () => {
    render(<NutritionBadge recipe={{ nutrition: nutrition(), ingredients: [] }} compact />);
    expect(screen.getByText("Chol 120 mg · High")).toBeInTheDocument();
    expect(screen.getByText("Sat fat 6 g · Moderate")).toBeInTheDocument();
    expect(screen.queryByText(/Sodium/)).toBeNull();
  });
  it("tells missing and doubtful numbers from low ones", () => {
    const low = nutrition({ cholesterol: 10, saturatedFat: 1 });
    const { container, rerender } = render(<NutritionBadge recipe={{ nutrition: low, ingredients: [] }} compact />);
    expect(container).toBeEmptyDOMElement();
    rerender(<NutritionBadge recipe={{ nutrition: low, ingredients: [], nutritionStale: true }} compact />);
    expect(screen.getByText("Unverified")).toBeInTheDocument();
    rerender(<NutritionBadge recipe={{ nutrition: null, ingredients: [] }} compact />);
    expect(screen.getByText("No nutrition data")).toBeInTheDocument();
  });
  it("lists the reasons on the recipe page", () => {
    render(<NutritionBadge recipe={{ nutrition: nutrition({ saturatedFat: 25 }), ingredients: [] }} />);
    expect(screen.getByText("Check these numbers")).toBeInTheDocument();
    expect(screen.getByText("Saturated fat is higher than total fat")).toBeInTheDocument();
    expect(screen.getByText("Saturated fat: 25 g · High")).toBeInTheDocument();
  });
  it("calls a value OK only when the numbers can be trusted", () => {
    const { rerender } = render(<NutritionBadge recipe={{ nutrition: nutrition(), ingredients: [] }} />);
    expect(screen.getByText("Sodium: 500 mg · OK")).toBeInTheDocument();
    rerender(<NutritionBadge recipe={{ nutrition: nutrition({ saturatedFat: 25 }), ingredients: [] }} />);
    expect(screen.getByText("Sodium: 500 mg")).toBeInTheDocument();
  });
});

describe("WeeklyNutritionSummary", () => {
  const meals = [{ nutrition: nutrition(), servings: 4 }, { nutrition: null, servings: 4 }];

  it("shows each nutrient per person with its budget and status", () => {
    render(<WeeklyNutritionSummary meals={meals} householdSize={2} />);
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows[0]).toMatch(/Cholesterol ≈ 240 mgBudget 240 mg · includes 2 high portionsClose/);
    expect(rows[1]).toMatch(/Saturated fat ≈ 12 gBudget 10.4 gOver/);
    expect(rows[2]).toMatch(/Sodium ≈ 1,000 mgBudget 1,840 mgOK/);
    expect(screen.getByText("(1 of 2 meals have nutrition data)")).toBeInTheDocument();
    expect(screen.getByText(/assuming 2 people eat every serving/)).toBeInTheDocument();
  });
  it("has nothing to show without nutrition", () => {
    const { container } = render(<WeeklyNutritionSummary meals={[meals[1]]} householdSize={2} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("EstimateNutritionButton", () => {
  beforeEach(() => refresh.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it("asks for an estimate, then reloads the recipe", async () => {
    const fetchMock = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    render(<EstimateNutritionButton recipeId="r1" label="Re-estimate nutrition" />);
    await userEvent.click(screen.getByRole("button", { name: "Re-estimate nutrition" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/recipes/r1/nutrition", { method: "POST" });
    expect(refresh).toHaveBeenCalled();
  });
  it("shows why it failed and can be tried again", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "Limit reached" }), { status: 429 }));
    render(<EstimateNutritionButton recipeId="r1" label="Estimate nutrition" />);
    await userEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Limit reached");
    expect(screen.getByRole("button", { name: "Estimate nutrition" })).toBeEnabled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

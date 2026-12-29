// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { HomeData } from "@/lib/home";

vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, onClick, ...rest }: React.ComponentProps<"a">) => (
      <a href={href} onClick={(e) => { e.preventDefault(); onClick?.(e); }} {...rest}>{children}</a>
    ),
  };
});

import ThisWeek from "../ThisWeek";

const meal = (id: string, title: string, over: object = {}) =>
  ({ id: `m-${id}`, mealType: "dinner", servingsOverride: null, recipe: { id, title, servings: 2, totalTimeMinutes: 30 }, ...over }) as HomeData["meals"][number];
const home = (over: Partial<HomeData> = {}): HomeData => ({
  hasRecipes: true, weekStart: "2026-12-27", defaultWeek: "2026-12-27", nextWeekMeals: 0,
  meals: [meal("r1", "Lentil Soup"), meal("r2", "Tacos", { mealType: "lunch", servingsOverride: 4 })],
  shopping: { checked: 12, total: 30, completed: false, list: "current" }, ...over,
});
const shopping = (over: Partial<HomeData["shopping"]>) => home({ shopping: { ...home().shopping, ...over } });

beforeEach(() => {
  document.cookie = "platemate-week=; max-age=0; path=/";
});

describe("a household with recipes", () => {
  it("sees this week's meals, with the servings planned", () => {
    render(<ThisWeek home={home()} />);
    expect(screen.getByText("Week of Dec 27")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lentil Soup/ })).toHaveAttribute("href", "/recipes/r1?from=%2F");
    const tacos = screen.getByRole("link", { name: /Tacos/ });
    expect(tacos).toHaveAttribute("href", "/recipes/r2?from=%2F&servings=4");
    expect(tacos).toHaveTextContent("Lunch · 30 min · 4 servings");
    expect(screen.getByText("12 of 30 checked")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Next week" })).toBeNull();
  });

  it.each<[Partial<HomeData["shopping"]>, string, RegExp]>([
    [{ list: "missing", checked: 0, total: 3 }, "This week's meals aren't on the list yet.", /Make the list/],
    [{ list: "outdated" }, "The plan changed since the list was made.", /Update the list/],
    [{ checked: 0, total: 0 }, "Nothing on the list yet.", /Open the list/],
    [{ completed: true }, "This week's shop is done.", /See the list/],
  ])("with shopping %j", (over, note, link) => {
    render(<ThisWeek home={shopping(over)} />);
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: link })).toHaveAttribute("href", "/grocery");
  });

  it("hears about next week once the shop is done", () => {
    const { unmount } = render(<ThisWeek home={{ ...shopping({ completed: true }), nextWeekMeals: 1 }} />);
    expect(screen.getByText("1 meal planned.")).toBeInTheDocument();
    unmount();
    render(<ThisWeek home={shopping({ completed: true })} />);
    expect(screen.getByRole("link", { name: /Plan next week/ })).toBeInTheDocument();
  });

  it("opens the week shown here, also when Plan would open on another", () => {
    render(<ThisWeek home={home({ defaultWeek: "2027-01-03" })} />);
    fireEvent.click(screen.getByRole("link", { name: /Open the plan/ }));
    expect(document.cookie).toContain("platemate-week=2026-12-27");
  });

  it("doesn't pin the week when it is the one that opens anyway", () => {
    render(<ThisWeek home={home({ meals: [] })} />);
    fireEvent.click(screen.getByRole("link", { name: /Plan this week/ }));
    expect(document.cookie).not.toContain("platemate-week");
  });
});

it("shows a new household its first steps", () => {
  render(<ThisWeek home={home({ hasRecipes: false, meals: [] })} />);
  expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/recipes/add", "/plan", "/grocery"]);
  expect(screen.queryByText("This week")).toBeNull();
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import RecipeRating from "../RecipeRating";

let calls: { method: string; rating?: number }[];
let respond: () => Promise<Response>;
const ok = async () => new Response("{}", { status: 200 });
const onDelete = vi.fn(async () => {});
const star = (name: string) => screen.getByRole("button", { name });

describe("RecipeRating", () => {
  beforeEach(() => {
    calls = [];
    respond = ok;
    refresh.mockClear();
    onDelete.mockReset();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      calls.push({ method: init.method!, ...(init.body ? JSON.parse(init.body as string) : {}) });
      return respond();
    });
  });

  it("rates at once, saves, and refreshes the averages", async () => {
    const user = userEvent.setup();
    render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: null, others: [{ userId: "p", name: "Alex", rating: 3 }] }} />);
    expect(screen.getByText(/Alex/)).toBeInTheDocument();
    await user.click(star("4 stars"));
    expect(star("4 stars")).toHaveAttribute("aria-pressed", "true");
    expect(calls).toEqual([{ method: "PUT", rating: 4 }]);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("clears when the current rating is tapped", async () => {
    const user = userEvent.setup();
    render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 1, others: [] }} />);
    await user.click(star("1 star"));
    expect(calls).toEqual([{ method: "DELETE" }]);
    expect(screen.getByText("Tap to rate")).toBeInTheDocument();
  });

  it("goes back to the saved rating and says so when saving fails", async () => {
    const user = userEvent.setup();
    respond = async () => new Response("{}", { status: 500 });
    render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 2, others: [] }} />);
    await user.click(star("5 stars"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save your rating");
    expect(star("2 stars")).toHaveAttribute("aria-pressed", "true");
  });

  it("saves quick taps in order, ending on the last one", async () => {
    const user = userEvent.setup();
    let release = () => {};
    respond = () => new Promise((r) => { release = () => r(new Response("{}", { status: 200 })); });
    render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: null, others: [] }} />);
    await user.click(star("2 stars"));
    await user.click(star("3 stars"));
    await user.click(star("5 stars"));
    expect(calls).toHaveLength(1);
    respond = ok;
    release();
    await waitFor(() => expect(calls).toEqual([{ method: "PUT", rating: 2 }, { method: "PUT", rating: 5 }]));
    expect(star("5 stars")).toHaveAttribute("aria-pressed", "true");
  });

  it("shows a rating that changed elsewhere", () => {
    const view = render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 2, others: [] }} />);
    view.rerender(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 5, others: [] }} />);
    expect(star("5 stars")).toHaveAttribute("aria-pressed", "true");
  });

  it("recovers when the save landed but its response was lost", async () => {
    const user = userEvent.setup();
    respond = async () => { throw new TypeError("network"); };
    const view = render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 2, others: [] }} />);
    await user.click(star("5 stars"));
    await screen.findByRole("alert");
    view.rerender(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 5, others: [] }} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    respond = ok;
    await user.click(star("2 stars")); // a real change, not "clear"
    expect(calls.at(-1)).toEqual({ method: "PUT", rating: 2 });
  });

  it("keeps the new rating when older data arrives while saving", async () => {
    const user = userEvent.setup();
    let release = () => {};
    respond = () => new Promise((r) => { release = () => r(new Response("{}", { status: 200 })); });
    const view = render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 2, others: [] }} />);
    await user.click(star("4 stars"));
    view.rerender(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 2, others: [] }} />);
    expect(star("4 stars")).toHaveAttribute("aria-pressed", "true");
    release();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(star("4 stars")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("offering to delete after a low rating", () => {
  const offer = () => screen.queryByText(/Won't make this again/);
  const others = [{ userId: "p", name: "Alex", rating: 4 }, { userId: "q", name: "Sam", rating: 1 }];
  const show = (mine: number | null, over: Partial<React.ComponentProps<typeof RecipeRating>> = {}) =>
    render(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine, others: [] }} {...over} />);

  beforeEach(() => {
    onDelete.mockReset();
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
  });

  it.each([["1 star", true], ["2 stars", true], ["3 stars", false], ["5 stars", false]])("%s: %s", async (name, offered) => {
    show(null);
    await userEvent.setup().click(star(name));
    if (offered) expect(await screen.findByText(/Won't make this again/)).toBeInTheDocument();
    else expect(offer()).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("doesn't come back on later visits", () => {
    show(1);
    expect(offer()).toBeNull();
  });

  it("names whoever rated it higher", async () => {
    show(null, { ratings: { mine: null, others } });
    await userEvent.setup().click(star("2 stars"));
    expect(await screen.findByText(/Won't make this again/)).toHaveTextContent("Won't make this again? Alex gave it 4 stars.");
  });

  it("goes away with Not now, a better rating, no rating, or a change on another phone", async () => {
    const user = userEvent.setup();
    const view = show(null);
    await user.click(star("2 stars"));
    await user.click(await screen.findByRole("button", { name: "Not now" }));
    expect(offer()).toBeNull();
    await user.click(star("1 star"));
    expect(await screen.findByText(/Won't make this again/)).toBeInTheDocument();
    await user.click(star("1 star")); // clears it
    expect(offer()).toBeNull();
    await user.click(star("2 stars"));
    await screen.findByText(/Won't make this again/);
    await user.click(star("4 stars"));
    expect(offer()).toBeNull();
    await user.click(star("2 stars"));
    await screen.findByText(/Won't make this again/);
    view.rerender(<RecipeRating recipeId="r" onDelete={onDelete} ratings={{ mine: 5, others: [] }} />);
    expect(offer()).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("waits for the rating to be saved, and isn't shown when that fails", async () => {
    let finish: (status: number) => void = () => {};
    vi.stubGlobal("fetch", () => new Promise((r) => { finish = (status) => r(new Response("{}", { status })); }));
    show(1);
    await userEvent.setup().click(star("2 stars"));
    expect(offer()).toBeNull();
    finish(500);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(offer()).toBeNull(); // back to 1 star, but that wasn't just chosen
  });

  it("asks to confirm once, then steps aside", async () => {
    let asked = () => {};
    onDelete.mockImplementation(() => new Promise<void>((r) => { asked = r; }));
    show(null);
    const user = userEvent.setup();
    await user.click(star("1 star"));
    await user.click(await screen.findByRole("button", { name: "Delete it" }));
    expect(screen.getByRole("button", { name: "Checking..." })).toBeDisabled();
    asked();
    await waitFor(() => expect(offer()).toBeNull());
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

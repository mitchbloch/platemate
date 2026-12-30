// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Recipe } from "@/lib/types";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...rest }: React.ComponentProps<"a">) => <a href={href} {...rest}>{children}</a> };
});

import RecipeDetail from "../RecipeDetail";

const recipe: Recipe = {
  id: "r1", householdId: "h", title: "Soup", sourceUrl: null, sourceName: null, description: null,
  cuisine: "american", mealType: "dinner", difficulty: "easy", servings: 2, totalTimeMinutes: null,
  ingredients: [], instructions: ["Simmer"], nutrition: null, nutritionStale: false, dietaryFlags: [], tags: [], imageUrl: null,
  isSlowCooker: false, createdAt: "", updatedAt: "v1",
};
let answers: Record<string, () => Response>;
let patches: Record<string, unknown>[];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  patches = [];
  answers = { PATCH: () => json({ success: true }), DELETE: () => json({ success: true }), GET: () => json({}) };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "PATCH") patches.push(JSON.parse(init.body as string));
    return answers[init.method!]();
  }));
  render(<RecipeDetail recipe={recipe} ratings={{ mine: null, others: [] }} cooked={{ today: false, last: null }} plan={{ weekStart: "2026-12-27", weekName: "this week", planned: false }} />);
});

describe("editing", () => {
  const conflict = () => json({ error: "Someone changed this recipe while you were editing", reason: "changed" }, 409);
  async function editTitle() {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.type(screen.getByDisplayValue("Soup"), " mine");
    await user.click(screen.getByRole("button", { name: "Save" }));
    return user;
  }

  it("says which version the edit started from", async () => {
    await editTitle();
    expect(patches).toEqual([expect.objectContaining({ title: "Soup mine", expectedUpdatedAt: "v1" })]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("keeps the edits when someone else saved, and can save them anyway", async () => {
    answers.PATCH = conflict;
    const user = await editTitle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone changed this recipe while you were editing. Your edits are still here.");
    expect(screen.getByDisplayValue("Soup mine")).toBeInTheDocument();
    answers.PATCH = () => json({ success: true });
    await user.click(screen.getByRole("button", { name: "Save mine anyway" }));
    expect(patches[1]).toMatchObject({ title: "Soup mine" });
    expect(patches[1]).not.toHaveProperty("expectedUpdatedAt");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can drop the edits for theirs", async () => {
    answers.PATCH = conflict;
    const user = await editTitle();
    await user.click(await screen.findByRole("button", { name: "Drop mine, show theirs" }));
    expect(router.refresh).toHaveBeenCalled();
    expect(screen.queryByDisplayValue("Soup mine")).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it("offers no overwrite for other errors", async () => {
    answers.PATCH = () => json({ error: "Title is too long" }, 400);
    await editTitle();
    expect(await screen.findByRole("alert")).toHaveTextContent("Title is too long");
    expect(screen.queryByRole("button", { name: "Save mine anyway" })).toBeNull();
  });
});

describe("deleting", () => {
  const ask = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    return { user, dialog: await screen.findByRole("alertdialog") };
  };

  it("says what else goes before anything is deleted", async () => {
    answers.GET = () => json({ thisWeek: false, laterWeeks: 0, pastWeeks: 3, cooked: true, rated: false, shared: false });
    const { user, dialog } = await ask();
    expect(dialog).toHaveTextContent("Also removes it from 3 past weeks, along with its cook history. This can't be undone.");
    expect(screen.getByRole("button", { name: "Keep it" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("warns in general when it can't check", async () => {
    answers.GET = () => json({ error: "no" }, 500);
    const { user, dialog } = await ask();
    expect(dialog).toHaveTextContent("Also removes it from any planned weeks");
    await user.click(screen.getByRole("button", { name: "Delete recipe" }));
    expect(router.push).toHaveBeenCalledWith("/recipes");
  });

  it("can start from a low rating, with the same question first", async () => {
    answers.PUT = () => json({ success: true });
    answers.GET = () => json({ thisWeek: true, laterWeeks: 0, pastWeeks: 0, cooked: false, rated: true, shared: false });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "2 stars" }));
    await user.click(await screen.findByRole("button", { name: "Delete it" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Also removes it from this week's plan, along with its ratings.");
    expect(screen.getByRole("button", { name: "Keep it" })).toHaveFocus();
    expect(vi.mocked(fetch).mock.calls.map(([, init]) => init?.method)).toEqual(["PUT", "GET"]);
    await user.click(screen.getByRole("button", { name: "Delete recipe" }));
    expect(router.push).toHaveBeenCalledWith("/recipes");
  });

  it("stays on the recipe when deleting fails", async () => {
    answers.DELETE = () => json({ error: "no" }, 500);
    const { user, dialog } = await ask();
    await user.click(screen.getByRole("button", { name: "Delete recipe" }));
    expect(dialog).toHaveTextContent("Couldn't delete the recipe");
    expect(router.push).not.toHaveBeenCalled();
  });
});

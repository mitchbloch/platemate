import { expect, it } from "vitest";
import { deleteWarning, type RecipeUsage } from "../deleteWarning";

const unused: RecipeUsage = { thisWeek: false, laterWeeks: 0, pastWeeks: 0, cooked: false, rated: false, shared: false };

it.each<[Partial<RecipeUsage>, string]>([
  [{}, ""],
  [{ pastWeeks: 1 }, "Also removes it from 1 past week."],
  [{ pastWeeks: 3, cooked: true }, "Also removes it from 3 past weeks, along with its cook history."],
  [{ thisWeek: true, laterWeeks: 2, pastWeeks: 3, cooked: true, rated: true, shared: true },
    "Also removes it from this week's plan, 2 later weeks, and 3 past weeks, along with its cook history and ratings. Its shared link stops working."],
  [{ rated: true }, "Also removes its ratings."],
  [{ shared: true }, "Its shared link stops working."],
])("%j", (usage, text) => expect(deleteWarning({ ...unused, ...usage })).toBe(text));

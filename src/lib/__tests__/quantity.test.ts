import { describe, expect, it } from "vitest";
import { MAX_SERVINGS, formatAmount, isServings } from "../quantity";

describe("formatAmount", () => {
  it.each([
    [0, "0"], [1, "1"], [0.5, "1/2"], [1.5, "1 1/2"], [0.25, "1/4"], [2.75, "2 3/4"], [0.125, "1/8"],
    [0.33, "1/3"], [0.67, "2/3"], [0.33 * 3, "1"], [0.67 * 1.5, "1"], [3 * (2 / 3), "2"],
    [0.4, "0.4"], [1.2, "1.2"], [28.35, "28 1/3"], [187.5, "188"], [453.6, "454"],
  ])("writes %s as %s", (quantity, text) => expect(formatAmount(quantity)).toBe(text));

  it("never shows a real amount as nothing", () => {
    expect(formatAmount(0.01)).toBe("0.01");
    expect(formatAmount(0.001)).toBe("0.01");
  });
});

it("accepts whole serving counts in range only", () => {
  for (const ok of [1, 3, MAX_SERVINGS]) expect(isServings(ok)).toBe(true);
  for (const bad of [0, -1, 1.5, MAX_SERVINGS + 1, NaN, "2", null, undefined]) expect(isServings(bad)).toBe(false);
});
